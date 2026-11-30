const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';

const RECEIPT_PROMPT = `You are an Indonesian receipt expense extractor.
Inspect this image and decide if it is a purchase receipt, invoice, or payment proof (QRIS/transfer).
Respond ONLY with valid JSON in this exact shape:
{
  "is_receipt": true | false,
  "merchant": "short store/merchant name",
  "items": [
    { "name": "item description", "amount_idr": 0 }
  ],
  "total_idr": 0
}

Rules:
- Extract EVERY individual purchased line item into "items".
- For each item, "amount_idr" must be the positive integer line total paid for that item in IDR (e.g. if "2 x 2.100 = 4.200", use 4200 and put "(2x)" in "name").
- Strip leading numeric SKU/barcode codes from item names (e.g. "062493 ROPPANG BUTTER SUGAR" -> "ROPPANG BUTTER SUGAR").
- Include positive extra charges like tax (PPN), service fee, or delivery fee as separate items if shown on the receipt. Do NOT include "Subtotal", "Total", "Dibayar", "Tunai", or "Kembali" as items.
- If it is a payment proof without itemized products (e.g. QRIS or bank transfer), leave "items" empty [] and set "merchant" and "total_idr".
- All amounts must be positive integers in IDR (no dots, commas, or "Rp").
- If the image is NOT a receipt/payment proof or unreadable, set "is_receipt": false, "items": [], "total_idr": 0.`;

/**
 * Extract individual IDR expense items from a receipt image buffer using Groq Vision API.
 * Returns an array of { item, amountIdr } (empty if not a readable receipt).
 */
export async function extractExpensesFromReceipt({
  imageBuffer,
  mimeType = 'image/jpeg',
  caption = '',
  apiKey,
  model = DEFAULT_GROQ_VISION_MODEL,
  fetchImpl = fetch,
}) {
  if (!apiKey) {
    throw new Error('GROQ_API_KEY is not configured');
  }

  const base64Image = imageBuffer.toString('base64');
  const userText = caption
    ? `User caption: "${caption}". Extract all individual items from this receipt image.`
    : 'Extract all individual items from this receipt image.';

  const response = await fetchImpl(GROQ_CHAT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: `${RECEIPT_PROMPT}\n\n${userText}` },
            {
              type: 'image_url',
              image_url: {
                url: `data:${mimeType};base64,${base64Image}`,
              },
            },
          ],
        },
      ],
    }),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Groq API error (${response.status}): ${errText.slice(0, 200)}`);
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (!content) return [];

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return [];
  }

  if (!parsed?.is_receipt) return [];

  const merchant = String(parsed.merchant || '').trim();
  const rawItems = Array.isArray(parsed.items) ? parsed.items : [];

  const validItems = rawItems
    .map((entry) => {
      const name = String(entry?.name || '').trim();
      const amountIdr = Math.round(Number(entry?.amount_idr));
      if (!name || !Number.isFinite(amountIdr) || amountIdr <= 0) {
        return null;
      }
      return { item: name, amountIdr };
    })
    .filter(Boolean);

  if (validItems.length > 0) {
    return validItems;
  }

  const totalIdr = Math.round(Number(parsed.total_idr));
  const fallbackItem = String(merchant || caption || 'Receipt').trim();
  if (Number.isFinite(totalIdr) && totalIdr > 0 && fallbackItem) {
    return [{ item: fallbackItem, amountIdr: totalIdr }];
  }

  return [];
}
