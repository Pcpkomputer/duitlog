const GROQ_CHAT_URL = 'https://api.groq.com/openai/v1/chat/completions';
export const DEFAULT_GROQ_VISION_MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';

const RECEIPT_PROMPT = `You are an Indonesian receipt expense extractor.
Inspect this image and decide if it is a purchase receipt, invoice, or payment proof (QRIS/transfer).
Respond ONLY with valid JSON in this exact shape:
{
  "is_receipt": true | false,
  "item": "short merchant or expense description (e.g. Indomaret, Kopi Kenangan, Transfer PLN)",
  "total_idr": 0
}

Rules:
- "total_idr" must be a positive integer in IDR (no dots, commas, or "Rp"). Use the final total paid, NOT "Tunai" or "Kembali".
- If the image is NOT a receipt/payment proof or the total cannot be read, set "is_receipt": false and "total_idr": 0.`;

/**
 * Extract an IDR expense from a receipt image buffer using Groq Vision API.
 * Returns { item, amountIdr } or null if not a readable receipt.
 */
export async function extractExpenseFromReceipt({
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
    ? `User caption: "${caption}". Extract the expense from this receipt image.`
    : 'Extract the expense from this receipt image.';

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
  if (!content) return null;

  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    return null;
  }

  if (!parsed?.is_receipt) return null;

  const amountIdr = Math.round(Number(parsed.total_idr));
  const item = String(parsed.item || caption || 'Receipt').trim();
  if (!Number.isFinite(amountIdr) || amountIdr <= 0 || !item) {
    return null;
  }

  return { item, amountIdr };
}
