// Synthetic two-page ASCII PDF, entirely in memory in the CI-only WebView.
(() => {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /Resources << >> >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] >>",
  ];
  let pdf = "%PDF-1.7\n";
  let xref = "xref\n0 5\n0000000000 65535 f \n";
  objects.forEach((object, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  pdf += `${xref}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;

  const stage = document.querySelector(".stage");
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(
    new File([pdf], "Zusatz.pdf", { type: "application/pdf" }),
  );
  const send = (type) =>
    stage.dispatchEvent(
      new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer }),
    );
  send("dragenter");
  if (!send("dragover")) send("drop");
})();
