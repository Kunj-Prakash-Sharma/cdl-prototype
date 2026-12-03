// Browser only: saves text the page already holds as a file (admin CSV downloads). Nothing is uploaded anywhere: the
// file is made in the tab from a Blob and the temporary link is removed straight away.

/** Saves `text` as `filename` (CSV by default) through a temporary download link. Call it from a click handler. */
export function saveTextFile(filename: string, text: string, type = "text/csv;charset=utf-8"): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
