// Synthetic two-page tagged PDF, entirely in memory in the CI-only WebView.
(() => {
  const content =
    "/Figure <</MCID 0>> BDC /OC /L BDC 20 20 50 50 re f EMC EMC\n";
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R /StructTreeRoot 5 0 R /MarkInfo << /Marked true >> /OCProperties << /OCGs [9 0 R] /D << /Order [9 0 R] >> >> >>",
    "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 /Resources << /Properties << /L 9 0 R >> >> >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 400] /Contents 8 0 R /StructParents 0 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 300] /Contents 8 0 R /StructParents 1 >>",
    "<< /Type /StructTreeRoot /K [6 0 R 7 0 R] /ParentTree << /Nums [0 [6 0 R] 1 [7 0 R]] >> /ParentTreeNextKey 2 >>",
    "<< /Type /StructElem /S /Figure /P 5 0 R /Pg 3 0 R /K 0 /Alt (Square) >>",
    "<< /Type /StructElem /S /Figure /P 5 0 R /Pg 4 0 R /K 0 /Alt (Square) >>",
    `<< /Length ${content.length} >>\nstream\n${content}endstream`,
    "<< /Type /OCG /Name (Masse) >>",
  ];
  let pdf = "%PDF-1.7\n";
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  objects.forEach((object, i) => {
    xref += String(pdf.length).padStart(10, "0") + " 00000 n \n";
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`;
  });
  pdf += `${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`;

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
