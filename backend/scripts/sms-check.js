// Run from backend/. Only the explicit send command consumes a test SMS.
import "dotenv/config";
import { checkSmsDelivery, sendSms } from "../src/lib/sms.js";

const [action, value] = process.argv.slice(2);
try {
  if (action === "status") {
    console.log(await checkSmsDelivery(value));
  } else if (action === "send" && /^\+260[79]\d{8}$/.test(value)) {
    const result = await sendSms(value, "BEKA SMS test. No action required.");
    if (!result.ok) throw new Error("Submission unconfirmed. Check SMSala before retrying.");
    console.log("Accepted. Check delivery with: node scripts/sms-check.js status " + result.messageId);
  } else {
    throw new Error("Use send +260XXXXXXXXX or status MESSAGE_ID");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
