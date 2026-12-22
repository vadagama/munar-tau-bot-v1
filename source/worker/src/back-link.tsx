import { ArrowLeft } from "lucide-react";

export function BackLink({ href, children }: { href: string; children: string }) {
  return <a className="resident-back" href={href}>
    <ArrowLeft size={16} aria-hidden="true" />{children}
  </a>;
}
