import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiClient } from "@/api/client";
import { MessageService } from "@/services/MessageService";
import { SecureImg } from "@/lib/file-url";
import { Button } from "@/components/ui/button";

export default function CaseConversation({ id }) {
  const [text, setText] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const { data = [], refetch, isError } = useQuery({
    queryKey: ["conversation", id],
    queryFn: () => MessageService.filter({ case_id: id }, "-created_date", 100),
    refetchInterval: 10000,
  });
  async function send() {
    if (lock.current || (!photo && !text.trim())) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (photo) {
        const body = new FormData();
        body.append("case_id", id);
        body.append("message", text.trim());
        body.append("file", photo);
        await apiClient.request("POST", "/integrations/upload", { body, isForm: true });
      } else await MessageService.create({ case_id: id, message: text.trim() });
      setPhoto(null);
      setText("");
      refetch();
    } catch (e) { setError(e.message || "Could not send message."); }
    finally { lock.current = false; setBusy(false); }
  }
  return <section className="my-6 space-y-3">
    <h2 className="font-bold text-lg">Messages with your response team</h2>
    {isError && <p role="alert">Could not load messages.</p>}
    {[...data].reverse().map(m => <article key={m.id} className={"rounded-2xl p-3 max-w-[85%] break-words " + (m.sender_role === "survivor" ? "ml-auto bg-primary text-primary-foreground" : "bg-muted")}>
      <small>{m.sender_role === "survivor" ? "You" : m.sender_name || "Response team"} · {new Date(m.created_date).toLocaleString()}</small>
      {m.photo_url && <SecureImg src={m.photo_url} alt="Case attachment" className="max-h-72 rounded-lg" />}
      <p>{m.message}</p>
    </article>)}
    <textarea disabled={busy} className="w-full rounded-xl p-3 bg-card border" placeholder="Write to the response team" value={text} onChange={e => setText(e.target.value)} />
    {photo && <p className="break-all">{photo.name} <button disabled={busy} className="underline" onClick={() => setPhoto(null)}>Remove photo</button></p>}
    <div className="flex gap-3 flex-wrap items-center">
      {["Choose photo", "Take photo"].map((label,i) => <label key={label} className="cursor-pointer text-primary font-medium focus-within:ring-2">{label}
        <input disabled={busy} className="sr-only" type="file" accept="image/jpeg,image/png,image/webp" capture={i ? "environment" : undefined}
          onChange={e => { if (e.target.files[0]) setPhoto(e.target.files[0]); e.target.value = ""; }} />
      </label>)}
      <Button disabled={busy || (!photo && !text.trim())} onClick={send}>{busy ? "Sending…" : "Send"}</Button>
    </div>
    {error && <p role="alert">{error}</p>}
  </section>;
}
