import type { ReactElement, ReactNode } from "react";

type CardProps = {
  children: ReactNode;
  labelledBy?: string;
  className?: string;
};

export function Card({
  children,
  labelledBy,
  className,
}: CardProps): ReactElement {
  return (
    <section
      aria-labelledby={labelledBy}
      className={["popup-card", className].filter(Boolean).join(" ")}
    >
      {children}
    </section>
  );
}
