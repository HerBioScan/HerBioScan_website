import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { PDFFont } from 'pdf-lib';
import type { LabelCoordinate, LabelFieldKey, LabelFont } from './labelTemplateCoordinates';

export type FillHerbariumLabelArgs = {
    templateBytes: ArrayBuffer | Uint8Array;
    fieldValues: Partial<Record<LabelFieldKey, string>>;
    coordinateMap: Partial<Record<LabelFieldKey, LabelCoordinate>>;
    outputSizePt: { width: number; height: number };
};

const STANDARD_FONT_BY_NAME: Record<LabelFont, StandardFonts> = {
    times: StandardFonts.TimesRoman,
    'times-italic': StandardFonts.TimesRomanItalic,
    'times-bold': StandardFonts.TimesRomanBold,
};

/**
 * Fills the pre-designed template PDF with field values and renders it onto a
 * new page sized to `outputSizePt` — the template artwork and every field's
 * coordinates/font size are scaled together by the same ratio, derived from
 * the template's own native page size, so coordinates in labelTemplateCoordinates.ts
 * only ever need to be measured once.
 */
export async function fillHerbariumLabel({
    templateBytes,
    fieldValues,
    coordinateMap,
    outputSizePt,
}: FillHerbariumLabelArgs): Promise<Uint8Array> {
    const templateDoc = await PDFDocument.load(templateBytes);
    const templatePage = templateDoc.getPages()[0];
    const nativeSize = templatePage.getSize();

    // Coordinates in labelTemplateCoordinates.ts are measured with a tool
    // (e.g. PyMuPDF) that normalizes to the page's CropBox, i.e. (0,0) at the
    // visible page's bottom-left. pdf-lib's embedPage/drawPage instead draws
    // using the page's raw content-stream coordinates, which are anchored to
    // the MediaBox — if MediaBox and CropBox don't share an origin (common
    // when a PDF is exported with the page cropped to a smaller visible area
    // than its nominal paper size), every coordinate needs that origin added
    // back in or text silently lands offset from the printed labels.
    const mediaBox = templatePage.getMediaBox();

    // pdf-lib stamps Producer/Creator ("pdf-lib (https://github.com/...)") and
    // dates into the Info dict by default, which fingerprints the stack.
    const outputDoc = await PDFDocument.create({ updateMetadata: false });
    const embeddedTemplate = await outputDoc.embedPage(templatePage);
    const outputPage = outputDoc.addPage([outputSizePt.width, outputSizePt.height]);

    const xScale = outputSizePt.width / nativeSize.width;
    const yScale = outputSizePt.height / nativeSize.height;
    const uniformScale = Math.min(xScale, yScale);

    outputPage.drawPage(embeddedTemplate, { x: 0, y: 0, xScale, yScale });

    const fontCache = new Map<LabelFont, PDFFont>();
    const fontFor = async (name: LabelFont = 'times') => {
        const cached = fontCache.get(name);
        if (cached) return cached;
        const font = await outputDoc.embedFont(STANDARD_FONT_BY_NAME[name]);
        fontCache.set(name, font);
        return font;
    };

    for (const key of Object.keys(coordinateMap) as LabelFieldKey[]) {
        const coord = coordinateMap[key];
        const value = fieldValues[key]?.trim();
        if (!coord || !value) continue;

        outputPage.drawText(value, {
            x: (coord.x + mediaBox.x) * xScale,
            y: (coord.y + mediaBox.y) * yScale,
            size: coord.fontSize * uniformScale,
            font: await fontFor(coord.font),
            maxWidth: coord.maxWidth ? coord.maxWidth * xScale : undefined,
            lineHeight: coord.lineHeight ? coord.lineHeight * uniformScale : undefined,
        });
    }

    return outputDoc.save();
}
