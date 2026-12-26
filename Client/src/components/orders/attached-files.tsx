"use client";

import { useEffect, useState } from "react";

import { apiRequest } from "@/lib/api";

type FileInfo = {
  id: string;
  originalFilename: string;
  status: "available" | "deleted";
};

// Read-only list of an item's files, with download links.
export function AttachedFiles({ fileIds }: { fileIds: string[] }) {
  const [files, setFiles] = useState<Record<string, FileInfo | null>>({});
  const idList = fileIds.join(",");

  useEffect(() => {
    let active = true;

    for (const id of idList ? idList.split(",") : []) {
      apiRequest<FileInfo>(`/api/files/${id}`)
        .then((res) => {
          if (active) setFiles((current) => ({ ...current, [id]: res.data }));
        })
        .catch(() => {
          if (active) setFiles((current) => ({ ...current, [id]: null }));
        });
    }

    return () => {
      active = false;
    };
  }, [idList]);

  if (fileIds.length === 0) return null;

  return (
    <ul className="mt-2 space-y-1 text-sm">
      {fileIds.map((id) => {
        const file = files[id];

        return (
          <li key={id}>
            {file && file.status === "available" ? (
              <a
                href={`${process.env.NEXT_PUBLIC_API_URL}/api/files/${id}/download`}
                className="break-all font-semibold text-brand hover:underline"
              >
                Download {file.originalFilename}
              </a>
            ) : (
              <span className="text-zinc-500">
                {file === undefined ? "Loading file..." : "File unavailable"}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
