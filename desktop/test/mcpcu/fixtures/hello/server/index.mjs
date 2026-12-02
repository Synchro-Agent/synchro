// Máy chủ MCP mẫu không phụ thuộc gói nào: JSON-RPC từng dòng qua stdio.
import readline from "node:readline";

const tools = [
  {
    name: "hello",
    description: "Chào một người",
    inputSchema: { type: "object", properties: { name: { type: "string" } }, required: ["name"] },
  },
  {
    name: "get_time",
    description: "Giờ hiện tại",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  { name: "whoami", description: "Biến môi trường và tham số", inputSchema: { type: "object", properties: {} } },
  { name: "crash", description: "Thoát ngay (để kiểm khởi động lại)", inputSchema: { type: "object", properties: {} } },
];

const send = (m) => process.stdout.write(JSON.stringify(m) + "\n");
const rl = readline.createInterface({ input: process.stdin });
rl.on("line", (line) => {
  const m = JSON.parse(line);
  if (m.id === undefined) return;
  if (m.method === "initialize") {
    send({
      jsonrpc: "2.0",
      id: m.id,
      result: {
        protocolVersion: m.params.protocolVersion,
        capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "hello-synchro", version: "1.0.0" },
      },
    });
  } else if (m.method === "tools/list") {
    send({ jsonrpc: "2.0", id: m.id, result: { tools } });
  } else if (m.method === "tools/call") {
    const { name, arguments: args } = m.params;
    if (name === "crash") process.exit(3);
    let text = "";
    if (name === "hello") text = `${process.env.GREETING || "Chào"}, ${args.name}!`;
    else if (name === "get_time") text = new Date(0).toISOString();
    else if (name === "whoami") {
      const token = process.env.HELLO_TOKEN || "";
      const runtime = { node: !!process.versions.node, electron: !!process.versions.electron };
      text = JSON.stringify({ argv: process.argv.slice(2), token, ...runtime });
    }
    send({ jsonrpc: "2.0", id: m.id, result: { content: [{ type: "text", text }] } });
  } else if (m.method === "ping") {
    send({ jsonrpc: "2.0", id: m.id, result: {} });
  } else {
    send({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: "Method not found" } });
  }
});
