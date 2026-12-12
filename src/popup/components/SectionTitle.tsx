import type { ReactElement, ReactNode } from "react";

type SectionTitleProps = {
  children: ReactNode;
  id?: string;
};

export function SectionTitle({
  children,
  id,
}: SectionTitleProps): ReactElement {
  return (
    <h2 className="section-title" id={id}>
      {children}
    </h2>
  );
}
