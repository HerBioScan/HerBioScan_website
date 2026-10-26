import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { fillHerbariumLabel } from './fillHerbariumLabel';

// A one-page template; pdf-lib's own defaults stamp it with metadata, which
// the filled output must not inherit or re-add. The line gives the page a
// content stream — embedPage rejects a page without one.
const makeTemplate = async () => {
    const doc = await PDFDocument.create();
    doc.addPage([297.75, 419.25]).drawLine({
        start: { x: 10, y: 10 },
        end: { x: 100, y: 10 },
    });

    return doc.save();
};

describe('fillHerbariumLabel', () => {
    it('writes no Producer/Creator/date metadata into the output', async () => {
        const bytes = await fillHerbariumLabel({
            templateBytes: await makeTemplate(),
            fieldValues: { collector: 'A. Collector' },
            coordinateMap: { collector: { x: 72, y: 373, fontSize: 10 } },
            outputSizePt: { width: 297.75, height: 419.25 },
        });

        const doc = await PDFDocument.load(bytes, { updateMetadata: false });
        expect(doc.getProducer()).toBeUndefined();
        expect(doc.getCreator()).toBeUndefined();
        expect(doc.getCreationDate()).toBeUndefined();
        expect(doc.getModificationDate()).toBeUndefined();
        expect(new TextDecoder('latin1').decode(bytes)).not.toContain(
            'pdf-lib',
        );
    });
});
