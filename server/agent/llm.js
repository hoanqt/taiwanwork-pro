/**
 * Mô hình AI, chọn một trong ba:
 *  - Không cài gì: agent chạy bằng bộ trả lời theo luật, miễn phí, không cần khóa.
 *  - LOCAL_AI_MODEL: mô hình mã nguồn mở chạy trên chính máy chủ qua Ollama, không cần khóa API.
 *  - ANTHROPIC_API_KEY: Claude, trả phí theo lượng dùng.
 */
class ClaudeModel {
  constructor({ apiKey, model = "claude-haiku-5-5", timeoutMs = 20000, fetchImpl = fetch }) {
    Object.assign(this, { apiKey, model, timeoutMs, fetchImpl });
  }
  async create({ system, messages, tools, signal }) {
    const res = await this.fetchImpl("https://api.anthropic.com/v1/messages", {
      method: "POST", signal,
      headers: { "content-type": "application/json", "x-api-key": this.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: this.model, max_tokens: 3000, system, messages, tools })
    });
    if (!res.ok) throw new Error(`Mô hình AI trả lỗi ${res.status}`);
    return res.json();
  }
}

/** Mô hình chạy tại chỗ qua Ollama. Đổi định dạng hai chiều để phần còn lại của agent không cần biết. */
class LocalModel {
  constructor({ url = "http://127.0.0.1:11434", model, timeoutMs = 90000, fetchImpl = fetch }) {
    Object.assign(this, { url: url.replace(/\/+$/, ""), model, timeoutMs, fetchImpl });
  }
  static toOllama(system, messages) {
    const out = [{ role: "system", content: system }], names = {};
    for (const m of messages) {
      if (typeof m.content === "string") { out.push({ role: m.role, content: m.content }); continue; }
      const uses = m.content.filter(b => b.type === "tool_use"), results = m.content.filter(b => b.type === "tool_result");
      for (const u of uses) names[u.id] = u.name;
      if (m.role === "assistant") out.push({ role: "assistant", content: m.content.filter(b => b.type === "text").map(b => b.text).join("\n"), ...(uses.length ? { tool_calls: uses.map(u => ({ function: { name: u.name, arguments: u.input } })) } : {}) });
      for (const r of results) out.push({ role: "tool", tool_name: names[r.tool_use_id], content: r.content });
    }
    return out;
  }
  async create({ system, messages, tools, signal }) {
    const res = await this.fetchImpl(`${this.url}/api/chat`, {
      method: "POST", signal, headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: this.model, stream: false, messages: LocalModel.toOllama(system, messages), tools: tools.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.input_schema } })) })
    });
    if (!res.ok) throw new Error(`Mô hình tại chỗ trả lỗi ${res.status}`);
    const m = (await res.json()).message || {};
    const text = String(m.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
    const uses = (m.tool_calls || []).map((c, i) => ({ type: "tool_use", id: `call_${messages.length}_${i}`, name: c.function.name, input: typeof c.function.arguments === "string" ? JSON.parse(c.function.arguments) : c.function.arguments || {} }));
    return { content: [...(text ? [{ type: "text", text }] : []), ...uses] };
  }
}

function modelFromEnv(env) {
  if (env.ANTHROPIC_API_KEY) return new ClaudeModel({ apiKey: env.ANTHROPIC_API_KEY, model: env.AI_MODEL || undefined });
  if (env.LOCAL_AI_MODEL) return new LocalModel({ url: env.LOCAL_AI_URL || undefined, model: env.LOCAL_AI_MODEL });
  return null;
}

/** Trần chi phí: hết số lượt trong ngày thì chuyển sang bộ trả lời theo luật. */
class DailyBudget {
  constructor(max, now = Date.now) { this.max = max; this.now = now; this.day = ""; this.used = 0; }
  take() {
    const d = new Date(this.now() + 7 * 3600e3).toISOString().slice(0, 10);
    if (d !== this.day) { this.day = d; this.used = 0; }
    if (this.used >= this.max) return false;
    this.used++; return true;
  }
}

module.exports = { ClaudeModel, LocalModel, DailyBudget, modelFromEnv };
