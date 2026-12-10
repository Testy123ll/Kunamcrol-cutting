import html2canvas from "html2canvas";
import { jsPDF } from "jspdf";

export async function shareOrDownloadElementPdf(
  elementId: string,
  filename: string,
  title: string
): Promise<"shared" | "downloaded"> {
  const el = document.getElementById(elementId);
  if (!el) throw new Error("Document preview not found");

  const canvas = await html2canvas(el, { scale: 2, backgroundColor: "#ffffff" });
  const imgData = canvas.toDataURL("image/png");
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const imgHeight = (canvas.height * pageWidth) / canvas.width;
  pdf.addImage(imgData, "PNG", 0, 0, pageWidth, imgHeight);

  const blob = pdf.output("blob");
  const file = new File([blob], filename, { type: "application/pdf" });

  if (
    typeof navigator !== "undefined" &&
    navigator.canShare &&
    navigator.canShare({ files: [file] })
  ) {
    await navigator.share({ files: [file], title });
    return "shared";
  }

  pdf.save(filename);
  return "downloaded";
}
