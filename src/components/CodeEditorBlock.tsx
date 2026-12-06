"use client";

import React, { useRef } from "react";
import { Edit3, FileCode2, Lock, RotateCcw } from "lucide-react";

interface CodeEditorBlockProps {
  code: string;
  language?: string;
  title?: string;
  editable?: boolean;
  onChange?: (nextCode: string) => void;
  onReset?: () => void;
  disablePaste?: boolean;
}

export default function CodeEditorBlock({
  code,
  language = "python",
  title = "buggy_code.py",
  editable = false,
  onChange,
  onReset,
  disablePaste = true,
}: CodeEditorBlockProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lines = code.replace(/\r\n/g, "\n").split("\n");
  const lineCount = Math.max(lines.length, editable ? 6 : lines.length);
  const editorHeightPx = lineCount * 24 + 24;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!editable || !onChange) return;
    if (e.key === "Tab") {
      e.preventDefault();
      const target = e.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      const next = `${code.slice(0, start)}    ${code.slice(end)}`;
      onChange(next);
      requestAnimationFrame(() => {
        if (textareaRef.current) {
          textareaRef.current.selectionStart = start + 4;
          textareaRef.current.selectionEnd = start + 4;
        }
      });
    }
  };

  return (
    <div className="overflow-hidden rounded-xl border border-sky-200 bg-white shadow-sm shadow-blue-900/5">
      {/* Editor Title Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-200 bg-sky-50 px-4 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="h-3 w-3 rounded-full bg-blue-300" />
            <span className="h-3 w-3 rounded-full bg-sky-400" />
            <span className="h-3 w-3 rounded-full bg-blue-600" />
          </div>
          <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-blue-900">
            <FileCode2 className="h-3.5 w-3.5 text-blue-600" />
            <span>{title}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="rounded bg-blue-100 px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-blue-700">
            {language}
          </span>
          {editable ? (
            <>
              <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-medium text-blue-700">
                <Edit3 className="h-3 w-3 text-blue-600" />
                Editable (Debug here)
              </span>
              {onReset && (
                <button
                  type="button"
                  onClick={onReset}
                  className="inline-flex items-center gap-1 rounded border border-sky-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 transition hover:bg-sky-100 hover:text-blue-800"
                  title="Restore original buggy code"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
            </>
          ) : (
            <span className="inline-flex items-center gap-1 rounded border border-sky-200 bg-white px-2 py-0.5 text-[11px] text-slate-600">
              <Lock className="h-3 w-3 text-blue-500" />
              Read-only
            </span>
          )}
        </div>
      </div>

      {/* Editor Body with Line Numbers */}
      {editable ? (
        <div className="flex bg-white font-mono text-sm">
          {/* Line Number Gutter */}
          <div
            aria-hidden="true"
            className="w-12 shrink-0 select-none border-r border-sky-100 bg-sky-50/50 py-3 pr-3 text-right text-xs leading-6 text-blue-400"
          >
            {Array.from({ length: lineCount }, (_, idx) => (
              <div key={idx} className="h-6 leading-6">
                {idx + 1}
              </div>
            ))}
          </div>

          {/* Interactive Code Textarea */}
          <textarea
            ref={textareaRef}
            value={code}
            onChange={(e) => onChange?.(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={(e) => {
              if (disablePaste) e.preventDefault();
            }}
            wrap="off"
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            style={{ height: `${editorHeightPx}px` }}
            className="min-w-0 flex-1 resize-none overflow-x-auto overflow-y-hidden bg-white px-4 py-3 font-mono text-sm leading-6 text-slate-900 outline-none focus:bg-sky-50/15"
          />
        </div>
      ) : (
        <div
          className="select-none overflow-x-auto bg-white py-3 font-mono text-sm leading-6"
          onCopy={(e) => e.preventDefault()}
        >
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, idx) => (
                <tr key={idx} className="transition-colors hover:bg-sky-50/70">
                  <td className="w-12 select-none border-r border-sky-100 bg-sky-50/50 px-3 text-right text-xs text-blue-400">
                    {idx + 1}
                  </td>
                  <td className="whitespace-pre px-4 text-slate-900">
                    {line.length > 0 ? line : " "}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
