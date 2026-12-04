import { reservePublicAnalysis } from '../../lib/public-analysis-limit';
import { publicQuiz, resultsEnabled } from '../../lib/quiz-environment';
import { normalizeScan, sealAnalysis } from "../../lib/personal-skin-results";

function frame(rectangle, width, height) {
  const {left, top, width: faceWidth, height: faceHeight} = rectangle ?? {};
  if (![left, top, faceWidth, faceHeight, width, height].every(Number.isInteger) ||
      width < 1 || height < 1 || width > 1280 || height > 1280 || faceWidth < 1 || faceHeight < 1) return null;
  const x = Math.max(0, left);
  const y = Math.max(0, top);
  const right = Math.min(width, left + faceWidth);
  const bottom = Math.min(height, top + faceHeight);
  return right > x && bottom > y ? [x / width, y / height, (right - x) / width, (bottom - y) / height] : null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });

  const { image, faceppConsent, width, height } = req.body ?? {};
  if (typeof image !== "string" || !image.trim()) {
    return res.status(400).json({ success: false, error: "Image required" });
  }

  if (resultsEnabled && (!process.env.SKIN_RESULTS_SECRET || faceppConsent !== true)) {
    return res.status(400).json({ success: false, error: "Preview consent or configuration missing" });
  }

  if (publicQuiz && (!process.env.DATABASE_URL || !process.env.SKIN_HANDOFF_SIGNING_KEY)) {
    return res.status(503).json({ success: false, error: "Quiz configuration incomplete" });
  }

  const apiKey = process.env.FACEPP_API_KEY;
  const apiSecret = process.env.FACEPP_API_SECRET;
  if (!apiKey || !apiSecret) {
    return res.status(503).json({ success: false, error: "Face++ is not configured" });
  }

  if (publicQuiz) {
    const address = req.headers['x-vercel-forwarded-for'];
    if (typeof address !== 'string' || !address.trim()) return res.status(403).json({ success: false });
    if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image) || image.length > 2500000) {
      return res.status(400).json({ success: false, error: "Unsupported photograph" });
    }
    try {
      if (!await reservePublicAnalysis(address)) return res.status(429).json({ success: false, error: "Please retry shortly" });
    } catch {
      return res.status(503).json({ success: false, error: "Analysis temporarily unavailable" });
    }
  }

  try {
    const response = await fetch("https://api-us.faceplusplus.com/facepp/v1/skinanalyze", {
      method: "POST",
      signal: AbortSignal.timeout(20000),
      body: new URLSearchParams({
        api_key: apiKey,
        api_secret: apiSecret,
        image_base64: image.replace(/^data:image\/\w+;base64,/, ""),
        need_filter: "1",
      }),
    });
    const data = await response.json().catch(() => null);
    const result = Array.isArray(data?.result) ? data.result[0] : data?.result;
    const fields = (value) => value && typeof value === "object" && !Array.isArray(value) ? Object.keys(value) : [];
    const diagnostics = {
      faceppStatus: response.status,
      responseFields: fields(data),
      resultFields: fields(result),
    };

    if (!response.ok || !data || data.error_message) {
      return res.status(502).json({ success: false, error: "Face++ request failed", diagnostics });
    }
    const validated = normalizeScan(result);
    if (resultsEnabled ? !Object.keys(validated).length : !diagnostics.resultFields.length) {
      return res.status(422).json({ success: false, error: "Face++ returned no recognized skin result", diagnostics });
    }

    const rectangle = frame(data.face_rectangle, width, height);
    if (publicQuiz) return res.status(200).json({ success: true, analysisToken: sealAnalysis(validated), rectangle });
    return res.status(200).json({ success: true, details: result, diagnostics, rectangle, analysisToken: resultsEnabled ? sealAnalysis(validated) : undefined });
  } catch {
    return res.status(502).json({ success: false, error: "Face++ response unavailable" });
  }
}
