import { bufferFromDoc, createDoc, qrBuffer } from '../server/src/documents/pdf/renderer.js';

export async function drawFixtureDocument(doc, { title, reference, person, date, summary, sections, verificationUrl }) {
  const width = doc.page.width - 100;
  doc.info.Creator = 'Valetudo HealthLink development fixtures';
  doc.rect(50, 50, width, 27).fill('#74472A');
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10)
    .text('SYNTHETIC TRAINING RECORD   /   NO OFFICIAL OR CLINICAL VALIDITY', 60, 60, { lineBreak: false });
  doc.fillColor('#213C38').fontSize(23).text(title, 50, 105, { width });
  doc.font('Helvetica').fontSize(11).fillColor('#435954').text(`Reference ${reference}     |     ${date}`, 50, 143, { width });
  doc.font('Helvetica-Bold').fontSize(13).fillColor('#213C38').text(person, 50, 174, { width });
  doc.font('Helvetica').fontSize(11).fillColor('#344845').text(summary, 50, 199, { width, lineGap: 3 });
  doc.moveDown(1.6);

  for (const [heading, text] of sections) {
    doc.font('Helvetica-Bold').fontSize(11).fillColor('#213C38').text(heading, { width });
    doc.moveDown(0.3).font('Helvetica').fillColor('#344845').text(text, { width, lineGap: 3 });
    doc.moveDown(1.15);
  }

  if (verificationUrl) {
    doc.image(await qrBuffer(verificationUrl), 50, 610, { width: 86 });
    doc.font('Helvetica').fontSize(10).fillColor('#435954')
      .text('Scan to check this synthetic record on the development server.', 153, 637, { width: width - 103 });
  }
  doc.moveTo(50, 742).lineTo(50 + width, 742).strokeColor('#CEDBD8').stroke();
  doc.font('Helvetica').fontSize(9).fillColor('#435954')
    .text('Campus Clinic Simulation  /  All names, identifiers, and findings are fictional.', 50, 758, { width });
}

export async function renderFixtureDocument(spec) {
  const doc = createDoc();
  doc.info.Title = spec.title;
  const buffer = bufferFromDoc(doc);
  await drawFixtureDocument(doc, spec);
  doc.end();
  return buffer;
}
