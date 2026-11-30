// Thin Claude wrapper: structured output via a single tool, with a JSON-in-text fallback.
// Callers always provide a deterministic fallback so the app works without an API key.
import Anthropic from '@anthropic-ai/sdk';
import { aiAvailable, config } from './config.js';

let client;
export async function structured({ system, prompt, tool, maxTokens = 2000 }) {
  if (!aiAvailable()) throw new Error('ANTHROPIC_API_KEY not set');
  client ||= new Anthropic({ apiKey: config.anthropicKey });
  const messages = [{ role: 'user', content: prompt }];
  for (let attempt = 0; attempt < 2; attempt++) {
    const msg = await client.messages.create({ model: config.anthropicModel, max_tokens: maxTokens, system, tools: [tool], messages });
    const block = msg.content.find((b) => b.type === 'tool_use' && b.name === tool.name);
    if (block) return block.input;
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { return JSON.parse(m[0]); } catch { /* retry */ } }
    messages.push({ role: 'assistant', content: text || '(no answer)' }, { role: 'user', content: `Call the ${tool.name} tool now.` });
  }
  throw new Error('Model did not return structured output');
}

/** Run fn with AI; on missing key or error use fallback(). Returns { value, generator }. */
export async function withFallback(aiFn, fallbackFn) {
  if (aiAvailable() && !config.forceRules) {
    try { return { value: await aiFn(), generator: `claude:${config.anthropicModel}` }; }
    catch (e) { console.warn('AI call failed, using rules fallback:', e.message); }
  }
  return { value: await fallbackFn(), generator: 'rules' };
}

/** Tool-use agent loop for the assistant. tools: [{ name, description, input_schema }], exec(name, input) → result. */
export async function agentLoop({ system, messages, tools, exec, maxTurns = 6 }) {
  client ||= new Anthropic({ apiKey: config.anthropicKey });
  const convo = [...messages];
  const trace = [];
  for (let turn = 0; turn < maxTurns; turn++) {
    const msg = await client.messages.create({ model: config.anthropicModel, max_tokens: 2500, system, tools, messages: convo });
    convo.push({ role: 'assistant', content: msg.content });
    const uses = msg.content.filter((b) => b.type === 'tool_use');
    if (!uses.length) return { text: msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n'), trace };
    const results = [];
    for (const u of uses) {
      let out;
      try { out = await exec(u.name, u.input); } catch (e) { out = { error: e.message }; }
      trace.push({ tool: u.name, input: u.input, result: out });
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 12000) });
    }
    convo.push({ role: 'user', content: results });
  }
  return { text: 'I ran out of steps — try a narrower request.', trace };
}
