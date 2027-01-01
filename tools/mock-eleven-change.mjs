// ElevenLabs giả lập đổi trong lúc đang chạy: model, giọng, thông số, công cụ mới, ngừng, từ chối, nguồn hỏng. Ra lệnh
// bằng POST /_debug/el, mỗi khóa một lệnh, ví dụ { addModel: { id: "eleven_v5", name: "Eleven v5" } }:
//   addModel {id, name, tool, raw}   dropModel {id}   deprecate {id, heir, on: "March 1, 2027"}
//   addVoice {id, name, lang, gender, use, category, lib, at}   renameVoice {id, name}   dropVoice {id}
//   endVoice {id, at}   addParam {path, name, schema, query}   dropParam {path, name}   dropPath {path}
//   addTool {path, op, get, files, reply: {json | text | base64, type, status, cost, location}, job: {id, polls, end}}
//   source {models | spec | docs | live: "down" | "empty" | "huge" | "html" | "half" | "slow" | "redirect" | null}
//   refuse [{model | field | format, plan}]   (null: thôi từ chối)
import { newFeed, speechModel } from "../tests/lib/elevenfeed.mjs";

/** Trạng thái thêm vào EL của mock-eleven.mjs. */
export const freshState = (models) => {
  const { spec, docs, live } = newFeed();
  return { models, spec, docs, live, bad: {}, reads: { models: 0, spec: 0, docs: 0, live: 0 }, refuse: [],
    tools: new Map(), jobs: new Map(), hidden: new Set(), renamed: new Map(), ends: new Map() };
};
const ENUM = { sfx: ["/v1/sound-generation"], music: ["/v1/music", "/v1/music/plan", "/v1/music/video-to-music"],
  videoMusic: ["/v1/music/video-to-music"], stems: ["/v1/music/stem-separation"], design: ["/v1/text-to-voice/design"],
  remix: ["/v1/text-to-voice/{voice_id}/remix"] };
const bodyOf = (op) => Object.values(op?.requestBody?.content ?? {})[0]?.schema?.properties ?? {};
const modelField = (props) => props.stem_variation_id ?? props.model_id;
/** Mã model mà một đường dẫn nhận theo mô tả API; null khi mô tả không liệt kê. */
export const allowed = (w, path) => modelField(bodyOf(w.spec.paths[path]?.post))?.enum ?? null;
export const inDocs = (w, id) => w.docs.includes(`\`${id}\``);

const DO = {
  addModel(w, { id, name = id, tool = "tts", raw }) {
    if (tool === "tts" || tool === "changer") {
      w.models.push(speechModel(id, name, { ...(tool === "changer"
        ? { can_do_text_to_speech: false, can_do_voice_conversion: true } : {}), ...raw }));
    } else if (ENUM[tool]) for (const p of ENUM[tool]) modelField(bodyOf(w.spec.paths[p]?.post))?.enum?.push(id);
    else if (tool === "stt") w.docs += `\n## ${name}\n\nTranscription of recorded audio. Pass \`${id}\` as \`model_id\`.\n`;
    else if (tool === "live") {
      w.docs += `\n## ${name}\n\nLive transcription. Pass \`${id}\` as the \`model_id\` query parameter.\n`;
      liveIds(w)?.push(id);
    } else w.docs = w.docs.replace(/(\n\| `eleven_v4` )/, `\n| \`${id}\` | ${name} | N/A |$1`);
  },
  dropModel(w, { id }) {
    w.models = w.models.filter((m) => m.model_id !== id);
    w.docs = w.docs.split("\n").filter((l) => !l.includes(`\`${id}\``)).join("\n");
    for (const p of Object.values(w.spec.paths)) {
      const f = modelField(bodyOf(p.post));
      if (f?.enum) f.enum = f.enum.filter((x) => x !== id);
    }
    const l = liveIds(w);
    if (l?.includes(id)) l.splice(l.indexOf(id), 1);
  },
  deprecate(w, { id, heir, on }) {
    w.docs = w.docs.split("\n").filter((l) => !(l.startsWith(`| \`${id}\``))).join("\n");
    if (on) w.docs = w.docs.replace("Please\n",
      `The \`${id}\` model is deprecated and will be removed on **${on}**. Please\n`);
    w.docs = w.docs.replace("\n\n## Character limits",
      `\n| \`${id}\` | Old | N/A | ${heir ? `\`${heir}\`` : "N/A"} |\n\n## Character limits`);
  },
  renameVoice(w, { id, name }) { w.renamed.set(id, name); },
  dropVoice(w, { id }) { w.hidden.add(id); },
  endVoice(w, { id, at }) { w.ends.set(id, at); },
  addParam(w, { path, name, schema, query }) {
    const op = w.spec.paths[path].post;
    if (query) (op.parameters ??= []).push({ name, in: "query", required: false, schema });
    else bodyOf(op)[name] = schema;
  },
  dropParam(w, { path, name }) { delete bodyOf(w.spec.paths[path].post)[name]; },
  dropPath(w, { path }) { delete w.spec.paths[path]; w.tools.delete(path); },
  addTool(w, { path, op, get, files, reply = {}, job }) {
    w.spec.paths[path] = { post: op };
    if (get) w.spec.paths[`${path}/{${job.id}}`] = { get };
    for (const [k, f] of Object.entries(files ?? {})) w.spec.paths[`${path}/{${job.id}}/${k}`] = { get: f };
    w.tools.set(path, { reply, job });
  },
  source(w, o) { Object.assign(w.bad, o); },
  refuse(w, l) { w.refuse = l ?? []; },
};
const liveIds = (w) => {
  if (typeof w.live === "string") w.live = JSON.parse(w.live);
  return w.live.channels["/v1/speech-to-text/realtime"].bindings.ws.query.properties.model_id.enum;
};
/** Làm các lệnh có trong thân yêu cầu; trả phần còn lại (cấu hình như trước). */
export function command(w, b) {
  const rest = {};
  for (const [k, v] of Object.entries(b)) if (Object.hasOwn(DO, k)) DO[k](w, v); else rest[k] = v;
  return rest;
}

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
/** Một nguồn hỏng theo ý; trả false khi nguồn đó không bị làm hỏng. */
export async function broken(w, res, key) {
  w.reads[key]++;
  const how = w.bad[key];
  if (!how) return false;
  if (how === "slow") { await wait(1500); return false; }
  if (how === "down") { res.writeHead(503); res.end("down"); } else if (how === "redirect") {
    res.writeHead(302, { location: "http://127.0.0.1:9/khac" }); res.end();
  } else if (how === "huge") { res.writeHead(200, { "content-length": "99999999" }); res.destroy?.(); } else {
    const full = typeof w[key] === "string" ? w[key] : JSON.stringify(w[key]);
    res.writeHead(200, { "content-type": how === "html" ? "text/html" : "application/json" });
    res.end(how === "empty" ? "" : how === "html" ? "<html><body>Error</body></html>" : full.slice(0, full.length / 2));
  }
  return true;
}
/** Ba nguồn công khai: mô tả API, trang model, mô tả kênh chép trực tiếp. */
export async function sourcePage(w, res, p) {
  const key = p.endsWith("/openapi.json") ? "spec" : p.endsWith("/models.md") ? "docs" : "live";
  if (await broken(w, res, key)) return true;
  const v = w[key];
  res.writeHead(200, { "content-type": "application/json" }); res.end(typeof v === "string" ? v : JSON.stringify(v));
  return true;
}

/** Lời từ chối đã hẹn cho lần gọi này: [mã, thân] như ElevenLabs trả; null khi không có. */
export function refusal(w, { model, fields, format }) {
  for (const r of w.refuse) {
    if (r.model && r.model === model) {
      return r.plan ? [403, { detail: { status: "subscription_required",
        message: `The model ${model} requires a higher subscription tier. Please upgrade.` } }]
        : [400, { detail: { status: "model_not_found",
          message: `A model with the model_id ${model} was not found.` } }];
    }
    if (r.field && fields.includes(r.field)) {
      return [422, { detail: [{ type: "value_error", loc: ["body", r.field], msg: "Unexpected value" }] }];
    }
    if (r.format && r.format === format) {
      return [r.plan ? 403 : 400, { detail: { status: "output_format_not_allowed",
        message: `The output_format ${format} is not available. ${r.plan ? "Please upgrade." : ""}` } }];
    }
  }
  return null;
}

/** Công cụ thêm bằng addTool: trả đúng thứ đã hẹn, việc lâu thì xong sau vài lần hỏi. */
export function toolReply(w, res, ep, method) {
  const path = [...w.tools.keys()].find((k) => ep === k || ep.startsWith(`${k}/`)
    || new RegExp(`^${k.replace("{voice_id}", "[\\w-]+")}$`).test(ep));
  if (!path) return false;
  const { reply, job } = w.tools.get(path), [id, part] = ep.slice(path.length + 1).split("/");
  const send = (r, code = r.status ?? 200) => {
    const body = r.json ? JSON.stringify(r.json) : r.base64 ? Buffer.from(r.base64, "base64") : r.text ?? "";
    res.writeHead(code, { "content-type": r.type ?? (r.json ? "application/json" : "audio/mpeg"),
      ...(r.cost ? { "character-cost": String(r.cost) } : {}), ...(r.location ? { location: r.location } : {}) });
    res.end(body);
    return true;
  };
  if (!job) return send(reply);
  if (method === "POST") {
    const jid = `job${w.jobs.size + 1}`;
    w.jobs.set(jid, 0);
    return send({ json: { [job.id]: jid, status: "queued" }, cost: reply.cost }, 202);
  }
  const n = w.jobs.get(id);
  if (n === undefined || job.end === "expired") return send({ json: {
    detail: { status: "not_found", message: "Not found" } } }, 404);
  if (part) return send(reply);
  w.jobs.set(id, n + 1);
  const over = n + 1 >= (job.polls ?? 2);
  return send({ json: { [job.id]: id, status: over ? job.end ?? "completed" : "processing",
    ...(over ? {} : { progress: 0.5 }), ...(over && job.link ? { outputs: { file: job.link } } : {}) } });
}
