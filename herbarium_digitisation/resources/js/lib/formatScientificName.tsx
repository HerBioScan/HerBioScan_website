import React from 'react';

const INFRASPECIFIC_RANKS = new Set([
    'subsp.', 'var.', 'f.', 'ssp.', 'cv.', 'subvar.', 'fo.',
    'nothosubsp.', 'nothossp.',
]);

export function formatScientificName(name: string, fallback: string = 'Unknown Species'): React.ReactNode {
    if (!name) return fallback;

    const parts = name.trim().split(/\s+/);

    if (parts.length === 1) return <i>{parts[0]}</i>;

    let cursor = 2;
    const nodes: React.ReactNode[] = [
        <i key="base">{parts[0]} {parts[1]}</i>,
    ];

    if (cursor < parts.length && INFRASPECIFIC_RANKS.has(parts[cursor].toLowerCase())) {
        nodes.push(<span key="rank"> {parts[cursor]}</span>);
        cursor++;
        if (cursor < parts.length && /^[a-z]/.test(parts[cursor])) {
            nodes.push(<i key="infra"> {parts[cursor]}</i>);
            cursor++;
        }
    }

    if (cursor < parts.length) {
        nodes.push(<span key="author"> {parts.slice(cursor).join(' ')}</span>);
    }

    return <>{nodes}</>;
}
