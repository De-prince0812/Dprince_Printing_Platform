"use client";

import { useEffect, useState } from "react";
import type { ChangeEvent } from "react";

import { apiRequest } from "@/lib/api";

// These match the server's rules. The server still checks every file.
const MAX_BYTES = 10_000_000;
const MAX_FILES = 10;
const ALLOWED = ["jpg", "jpeg", "png", "pdf", "psd", "svg", "docx"];

type UploadedFile = { id: string; originalFilename: string };

type ItemFilesProps = {
  itemId: number;
  fileIds: string[];
  onChange: (fileIds: string[]) => void;
  onBusyChange: (uploading: boolean) => void;
};

export function ItemFiles({
  itemId,
  fileIds,
  onChange,
  onBusyChange,
}: ItemFilesProps) {
  const [names, setNames] = useState<Record<string, string>>({});
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");

  // A reopened draft has only ids, so ask the server for the names.
  const idList = fileIds.join(",");

  useEffect(() => {
    let active = true;

    for (const id of idList ? idList.split(",") : []) {
      apiRequest<UploadedFile>(`/api/files/${id}`)
        .then((response) => {
          if (!active) return;
          setNames((current) => ({
            ...current,
            [id]: response.data.originalFilename,
          }));
        })
        .catch(() => {
          if (!active) return;
          setNames((current) => ({ ...current, [id]: "Unavailable file" }));
        });
    }

    return () => {
      active = false;
    };
  }, [idList]);

  async function handleSelect(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const chosen = Array.from(input.files ?? []);
    input.value = ""; // lets the same file be chosen again
    if (chosen.length === 0) return;

    setError("");

    if (fileIds.length + chosen.length > MAX_FILES) {
      setError(`Each item can have at most ${MAX_FILES} files.`);
      return;
    }

    setUploading(true);
    onBusyChange(true);

    let ids = fileIds;
    const problems: string[] = [];

    // One file per request, as the server expects.
    for (const file of chosen) {
      const extension = file.name.split(".").pop()?.toLowerCase() ?? "";

      if (!ALLOWED.includes(extension)) {
        problems.push(`${file.name}: this file type is not accepted.`);
        continue;
      }
      if (file.size > MAX_BYTES) {
        problems.push(`${file.name}: the file is larger than 10 MB.`);
        continue;
      }

      const body = new FormData();
      body.append("file", file);

      try {
        const response = await apiRequest<UploadedFile>("/api/files", {
          method: "POST",
          body,
        });
        const { id, originalFilename } = response.data;
        setNames((current) => ({ ...current, [id]: originalFilename }));
        ids = [...ids, id];
        onChange(ids);
      } catch (uploadError) {
        const message =
          uploadError instanceof Error ? uploadError.message : "Upload failed.";
        problems.push(`${file.name}: ${message}`);
      }
    }

    setError(problems.join("\n"));
    setUploading(false);
    onBusyChange(false);
  }

  const inputId = `files-${itemId}`;

  return (
    <div className="mt-5 border-t border-slate-200 pt-4">
      <label htmlFor={inputId} className="text-sm font-semibold text-slate-800">
        Artwork and documents
      </label>
      <p className="mt-1 text-xs text-slate-500">
        JPG, PNG, PDF, PSD, SVG or DOCX, up to 10 MB each. Save the draft to
        keep your changes.
      </p>

      {fileIds.length > 0 && (
        <ul className="mt-3 space-y-2">
          {fileIds.map((id) => (
            <li
              key={id}
              className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm"
            >
              <a
                href={`${process.env.NEXT_PUBLIC_API_URL}/api/files/${id}/download`}
                className="min-w-0 truncate text-blue-700 hover:underline"
              >
                {names[id] ?? "Loading..."}
              </a>
              <button
                type="button"
                disabled={uploading}
                onClick={() => onChange(fileIds.filter((other) => other !== id))}
                className="shrink-0 text-xs font-semibold text-red-700 hover:underline disabled:opacity-50"
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      <input
        id={inputId}
        type="file"
        multiple
        accept={ALLOWED.map((extension) => `.${extension}`).join(",")}
        disabled={uploading || fileIds.length >= MAX_FILES}
        onChange={handleSelect}
        className="mt-3 block w-full text-sm text-slate-600 file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-blue-700 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-white hover:file:bg-blue-800 disabled:opacity-50 disabled:file:cursor-not-allowed"
      />

      {uploading && (
        <p role="status" className="mt-2 text-xs text-slate-600">
          Uploading...
        </p>
      )}

      {error && (
        <p role="alert" className="mt-2 whitespace-pre-line text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}