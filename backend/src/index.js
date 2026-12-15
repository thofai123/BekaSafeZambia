import "dotenv/config";
import { buildApp } from "./app.js";
import { startEscalationLoop } from "./lib/escalation.js";

const PORT = Number(process.env.PORT) || 8080;

buildApp().listen(PORT, () => {
  console.log(`BEKA backend listening on :${PORT}`);
  startEscalationLoop();
});
