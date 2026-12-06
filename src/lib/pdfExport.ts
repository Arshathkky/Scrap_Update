export async function exportHtmlElementToPdf(element: HTMLElement, filename: string) {
  const { default: html2pdf } = await import('html2pdf.js');
  await html2pdf().set({
    margin: 8,
    filename: `${filename}.pdf`,
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', scrollY: 0 },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' },
  }).from(element).save();
}
