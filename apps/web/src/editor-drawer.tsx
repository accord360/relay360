import type { ReactNode, RefObject } from "react";
import { Button } from "@accord360/ui";
import { X } from "lucide-react";
import { t, useLocale } from "./i18n";

export function EditorDrawer({
  panel,
  title,
  children,
}: {
  panel: RefObject<HTMLDialogElement | null>;
  title: string;
  children: ReactNode;
}) {
  useLocale();
  return (
    <dialog
      ref={panel}
      className="editor-drawer"
      aria-label={title}
      onClick={(event) => {
        if (event.target === event.currentTarget) panel.current?.close();
      }}
    >
      <div className="drawer-body">
        <div className="drawer-heading">
          <h2>{title}</h2>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("Close")}
            onClick={() => panel.current?.close()}
          >
            <X size={18} />
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
