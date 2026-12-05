import { Link } from "@tanstack/react-router";
import { ArrowUpRight } from "lucide-react";

export function MeridianMark({ inverse = false, compact = false }: { inverse?: boolean; compact?: boolean }) {
  return (
    <span className={`inline-flex items-center gap-3 ${inverse ? "text-white" : "text-primary"}`}>
      <span className={`grid size-10 shrink-0 place-items-center rounded-sm border ${inverse ? "border-white/20 bg-white/10" : "border-primary/15 bg-primary"}`}>
        <span className={`font-serif text-xl font-bold ${inverse ? "text-white" : "text-primary-foreground"}`}>S</span>
      </span>
      {!compact && (
        <span className="flex flex-col leading-tight">
          <span className="text-[16px] font-bold tracking-[0.02em]">Shashwat Hardware</span>
          <span className={`mt-1 text-[10px] tracking-[0.04em] ${inverse ? "text-white/65" : "text-muted-foreground"}`}>HUMAN RESOURCES</span>
        </span>
      )}
    </span>
  );
}

export function BrandLink({ inverse = false }: { inverse?: boolean }) {
  return (
    <Link to="/" className="inline-flex items-center gap-3" aria-label="Shashwat Hardware home">
      <MeridianMark inverse={inverse} />
    </Link>
  );
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return <a href={href} className="inline-flex items-center gap-2 font-bold text-primary transition-colors hover:text-meridian-blue">{children}<ArrowUpRight className="size-4" /></a>;
}
