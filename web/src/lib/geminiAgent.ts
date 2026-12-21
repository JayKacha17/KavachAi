const GEMINI_KEY = 'kavach_ai_gemini_key_v1';
export const loadGeminiKey = () => { try { return localStorage.getItem(GEMINI_KEY) ?? ''; } catch { return ''; } };
export const saveGeminiKey = (k: string) => {
  try { k.trim() ? localStorage.setItem(GEMINI_KEY, k.trim()) : localStorage.removeItem(GEMINI_KEY); } catch {}
};

export async function refineAlertWithGemini(apiKey: string, place: string, draft: string, summary: string): Promise<string> {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          role: 'user',
          parts: [{
            text: `Rewrite this emergency alert to be calm, concrete, and max 140 ASCII chars for BLE mesh/SMS. Do NOT invent facts.\nPlace: ${place}\nContext: ${summary}\nDraft: ${draft}\nReturn only JSON {"msg":"..."}`
          }]
        }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json' }
      })
    }
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = (await res.json()) as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> };
  const parsed = JSON.parse(data.candidates?.[0]?.content?.parts?.[0]?.text ?? '{}') as { msg?: string };
  if (!parsed.msg) throw new Error('Invalid Gemini response');
  return parsed.msg.slice(0, 155);
}
