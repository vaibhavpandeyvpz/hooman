import type { HoomanPermissionRequestPayload } from "../global";
import { Button } from "./Button.js";

export function PermissionModal({
  request,
  onRespond,
  project,
}: {
  request: HoomanPermissionRequestPayload;
  project?: string;
  onRespond: (optionId: string) => void;
}) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black/60">
      <div className="w-[28rem] max-h-[85vh] overflow-y-auto rounded-md border border-slate-800 bg-slate-900 p-4">
        <div className="mb-3 text-[13px] font-medium">
          {project && (
            <p className="mb-2 break-all text-xs text-hooman-muted">
              {project}
            </p>
          )}
          {request.toolCall.title ?? "Allow this tool?"}
        </div>
        {!request._meta?.["hoomanjs/ask_user"] && (
          <pre className="mb-3 max-h-60 overflow-auto whitespace-pre-wrap break-words text-xs">
            {JSON.stringify(request.toolCall.rawInput, null, 2)}
          </pre>
        )}
        {typeof request._meta?.["hoomanjs/approval_scope"] === "string" && (
          <p className="mb-3 text-xs text-hooman-warning">
            Always allows {request._meta["hoomanjs/approval_scope"]}
          </p>
        )}
        <div className="flex flex-col gap-2">
          {request.options.map((option) => (
            <Button
              key={option.optionId}
              variant={option.kind !== "allow_once" ? "secondary" : "primary"}
              onClick={() => onRespond(option.optionId)}
            >
              {option.name}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
