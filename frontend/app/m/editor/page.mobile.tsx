"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import EditorShell from "@/components/EditorShell";
import PhoneControls from "@/lib/mobile/PhoneControls";

/**
 * The phone app's editor page (/m/editor/?id=<project id>): the same editor as the desktop app's /editor/<id>,
 * laid out for a phone (lib/mobile/PhoneControls.tsx, lib/mobile/phone.css).
 */
function PhoneEditor() {
  const id = useSearchParams().get("id");
  return id ? <><EditorShell key={id} projectId={id} /><PhoneControls /></> : null;
}

export default function PhoneEditorPage() {
  return <Suspense fallback={null}><PhoneEditor /></Suspense>;
}
