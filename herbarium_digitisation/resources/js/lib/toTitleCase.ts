export const toTitleCase = (s: string) =>
    s.replace(
        /\p{L}[\p{L}\p{N}']*/gu,
        (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase(),
    );
