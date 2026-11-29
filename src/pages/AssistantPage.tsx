import { useEffect } from "react";
import { useChat } from "../ai/chat";
import { AssistantPanel } from "../components/AssistantPanel";

export default function AssistantPage() {
  const setOpen = useChat((s) => s.setOpen);
  useEffect(() => setOpen(false), [setOpen]);
  return (
    <div className="mx-auto h-full max-w-3xl">
      <AssistantPanel autoFocus />
    </div>
  );
}
