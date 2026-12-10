import type { Metadata } from "next";
import { ReceiverView } from "@/components/ReceiverView";

export const metadata: Metadata = {
  title: "Shared document · DocDrop",
};

export default function ReceiverPage() {
  return <ReceiverView />;
}
