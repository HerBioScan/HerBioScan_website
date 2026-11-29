import { Info } from 'lucide-react';
import React from 'react';
import styled from 'styled-components';
import { useTranslation } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';
import { typography } from '@/styles/shared';

// The click-to-reveal glossary of the species gallery's filters (and of /species/compare): short,
// plain-language glosses for the measurement target and each morphological-attribute category.

export interface TraitInfoData {
    intro: TranslationKey;
    items: { term: string; meaning: TranslationKey }[];
}

export const TARGET_INFO: TraitInfoData = {
    intro: 'gloss.i1',
    items: [
        { term: 'Whole Leaf', meaning: 'gloss.m1' },
        { term: 'Blade', meaning: 'gloss.m2' },
        { term: 'Petiole', meaning: 'gloss.m3' },
        { term: 'Aspect Ratio', meaning: 'gloss.m4' },
    ],
};

export const TRAIT_INFO: Record<string, TraitInfoData> = {
    habit: {
        intro: 'gloss.i2',
        items: [
            { term: 'Canopy', meaning: 'gloss.m5' },
            { term: 'Emergent Tree', meaning: 'gloss.m6' },
            { term: 'Main Canopy Tree', meaning: 'gloss.m7' },
        ],
    },
    'leaf texture': {
        intro: 'gloss.i3',
        items: [
            { term: 'Chartaceous', meaning: 'gloss.m8' },
            { term: 'Coriaceous', meaning: 'gloss.m9' },
            { term: 'Thickly Coriaceous', meaning: 'gloss.m10' },
            { term: 'Thinly Coriaceous', meaning: 'gloss.m11' },
        ],
    },
    'leaf surface': {
        intro: 'gloss.i4',
        items: [
            { term: 'Bullate', meaning: 'gloss.m12' },
            { term: 'Concave', meaning: 'gloss.m13' },
            { term: 'Corrugated', meaning: 'gloss.m14' },
            { term: 'Flat', meaning: 'gloss.m15' },
            { term: 'Folded Between Veins', meaning: 'gloss.m16' },
            { term: 'Shiny', meaning: 'gloss.m17' },
            { term: 'Undulate', meaning: 'gloss.m18' },
        ],
    },
    'leaf blade': {
        intro: 'gloss.i5',
        items: [
            { term: 'Elliptic', meaning: 'gloss.m19' },
            { term: 'Lanceolate', meaning: 'gloss.m20' },
            { term: 'Oblong', meaning: 'gloss.m21' },
            { term: 'Obovate', meaning: 'gloss.m22' },
            { term: 'Ovate', meaning: 'gloss.m23' },
            { term: 'Suborbicular', meaning: 'gloss.m24' },
        ],
    },
    'leaf base': {
        intro: 'gloss.i6',
        items: [
            { term: 'Cordate', meaning: 'gloss.m25' },
            { term: 'Cuneate', meaning: 'gloss.m26' },
            { term: 'Obtuse', meaning: 'gloss.m27' },
            { term: 'Subcordate', meaning: 'gloss.m28' },
            { term: 'Subpeltate', meaning: 'gloss.m29' },
        ],
    },
    'leaf apex': {
        intro: 'gloss.i7',
        items: [
            { term: 'Acuminate', meaning: 'gloss.m30' },
            { term: 'Acute', meaning: 'gloss.m31' },
            { term: 'Cuspidate', meaning: 'gloss.m32' },
            { term: 'Obtuse', meaning: 'gloss.m27' },
            { term: 'Retuse', meaning: 'gloss.m33' },
            { term: 'Subacute', meaning: 'gloss.m34' },
        ],
    },
    'leaf margin': {
        intro: 'gloss.i8',
        items: [
            { term: 'Revolute', meaning: 'gloss.m35' },
            { term: 'Sinuate', meaning: 'gloss.m18' },
            { term: 'Straight', meaning: 'gloss.m36' },
            { term: 'Undulate', meaning: 'gloss.m37' },
        ],
    },
    midrib: {
        intro: 'gloss.i9',
        items: [
            { term: 'Elevated Above', meaning: 'gloss.m38' },
            { term: 'Flat Above', meaning: 'gloss.m39' },
            { term: 'Prominent Below', meaning: 'gloss.m40' },
            { term: 'Sunken Above', meaning: 'gloss.m41' },
        ],
    },
    'lateral veins': {
        intro: 'gloss.i10',
        items: [
            { term: 'Ascending', meaning: 'gloss.m42' },
            { term: 'Dense', meaning: 'gloss.m43' },
            { term: 'Forming Intramarginal Vein', meaning: 'gloss.m44' },
            { term: 'Prominent Below', meaning: 'gloss.m40' },
            { term: 'Spreading', meaning: 'gloss.m45' },
            { term: 'Sunken Above', meaning: 'gloss.m41' },
            { term: 'Well-Spaced', meaning: 'gloss.m46' },
        ],
    },
    'intercostal venation': {
        intro: 'gloss.i11',
        items: [
            { term: 'Dense', meaning: 'gloss.m47' },
            { term: 'Elevated', meaning: 'gloss.m48' },
            { term: 'Obscure', meaning: 'gloss.m49' },
            { term: 'Scalariform', meaning: 'gloss.m50' },
            { term: 'Subreticulate', meaning: 'gloss.m51' },
        ],
    },
    petiole: {
        intro: 'gloss.i12',
        items: [
            { term: 'Articulated', meaning: 'gloss.m52' },
            { term: 'Geniculate', meaning: 'gloss.m53' },
            { term: 'Rugose', meaning: 'gloss.m54' },
            { term: 'Slender', meaning: 'gloss.m55' },
            { term: 'Stout', meaning: 'gloss.m56' },
        ],
    },
};


const InfoIconButton = styled.button`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    width: 1.15rem;
    height: 1.15rem;
    border: 1px solid ${(p) => p.theme.accent}60;
    border-radius: 50%;
    background: ${(p) => p.theme.accent}18;
    color: ${(p) => p.theme.accent};
    cursor: pointer;
    flex-shrink: 0;

    &:hover,
    &[data-state='open'] {
        background: ${(p) => p.theme.accent};
        color: ${(p) => p.theme.cardBg};
    }
`;

const TraitInfoPanel = styled.div`
    margin: -0.15rem 0 0;
    padding: 0.6rem 0.75rem;
    border-radius: 0.5rem;
    background: ${(p) => p.theme.accent}12;
    border: 1px solid ${(p) => p.theme.accent}30;
    color: ${(p) => p.theme.text};
    font-size: ${typography.sizes.small};
    line-height: 1.45;
`;

const TraitInfoIntro = styled.p`
    margin: 0 0 0.4rem;
`;

const TraitInfoList = styled.div`
    display: flex;
    flex-direction: column;
    gap: 0.2rem;
`;

const TraitInfoItem = styled.p`
    margin: 0;

    strong {
        font-weight: 700;
    }
`;

export function TraitInfoButton({ open, onClick, label }: { open: boolean; onClick: () => void; label: string }) {
    return (
        <InfoIconButton
            type="button"
            aria-label={label}
            aria-expanded={open}
            data-state={open ? 'open' : 'closed'}
            onClick={onClick}
        >
            <Info size={14} />
        </InfoIconButton>
    );
}

export function TraitInfoContent({ data }: { data: TraitInfoData }) {
    const { t } = useTranslation();
    return (
        <TraitInfoPanel>
            <TraitInfoIntro>{t(data.intro)}</TraitInfoIntro>
            <TraitInfoList>
                {data.items.map((item) => (
                    <TraitInfoItem key={item.term}>
                        <strong>{item.term}:</strong> {t(item.meaning)}
                    </TraitInfoItem>
                ))}
            </TraitInfoList>
        </TraitInfoPanel>
    );
}
