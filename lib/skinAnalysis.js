// Use the server-side Face++ endpoint; never expose credentials in browser code.
export default async function analyzeSkin(imageData) {
  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ image: imageData }),
    });
    const data = await response.json();
    if (!response.ok || !data.success) return { passed: false, error: "Не вдалося виконати аналіз" };
    return { passed: true, details: data.details, analysisToken: data.analysisToken };
  } catch {
    return { passed: false, error: "Помилка зв'язку з сервісом аналізу" };
  }
}
