import { X } from "lucide-react";
import { quickExit } from "@/lib/quickExit";
import { useEffect } from "react";

export default function QuickExitButton() {
  useEffect(() => {
    let taps = [], down;
    const start = e => {
      if (!e.isPrimary || e.button || e.target.closest("button,a,input,textarea,select,label,[role=button],[contenteditable]")) {
        taps = [];
        down = null;
      } else down = e;
    };
    const finish = e => {
      if (!down || e.pointerId !== down.pointerId || e.timeStamp - down.timeStamp > 300 ||
          Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 14) { taps = []; return; }
      taps = taps.filter(t => e.timeStamp - t.timeStamp < 850 && Math.hypot(t.clientX - e.clientX, t.clientY - e.clientY) < 45);
      taps.push(e);
      if (taps.length === 3) quickExit();
    };
    document.addEventListener("pointerdown", start, true);
    document.addEventListener("pointerup", finish, true);
    return () => {
      document.removeEventListener("pointerdown", start, true);
      document.removeEventListener("pointerup", finish, true);
    };
  }, []);
  return <button onClick={quickExit} className="flex gap-1 items-center text-sm rounded-full bg-muted px-3 py-2"><X size={14} />Quick exit</button>;
}
