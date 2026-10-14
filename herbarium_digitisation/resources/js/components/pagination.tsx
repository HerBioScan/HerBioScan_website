import styled from 'styled-components';
import { useTranslation } from '@/lib/i18n';
import { typography } from '@/styles/shared';

const PaginationBar = styled.nav`
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    margin: 2rem 0 3rem;
`;

const PageNumberBtn = styled.button<{ $active?: boolean; $wide?: boolean }>`
    min-width: 2.25rem;
    height: 2.25rem;
    padding: 0 ${(p) => (p.$wide ? '0.9rem' : '0.6rem')};
    background: ${(p) => (p.$active ? p.theme.accent : p.theme.cardBg)};
    color: ${(p) => (p.$active ? '#fff' : p.theme.text)};
    border: 1.5px solid
        ${(p) => (p.$active ? p.theme.accent : p.theme.mutedText + '40')};
    border-radius: 8px;
    font-size: ${typography.sizes.small};
    font-weight: 700;
    cursor: pointer;
    transition:
        background 0.15s,
        color 0.15s;

    &:hover:not(:disabled) {
        border-color: ${(p) => p.theme.accent};
        color: ${(p) => (p.$active ? '#fff' : p.theme.accent)};
    }
    &:disabled {
        opacity: 0.35;
        cursor: default;
    }
`;

function getPaginationItems(
    page: number,
    totalPages: number,
): (number | '...')[] {
    if (totalPages <= 7) {
        return Array.from({ length: totalPages }, (_, i) => i + 1);
    }
    if (page <= 3) return [1, 2, 3, 4, 5, '...', totalPages];
    if (page >= totalPages - 2) {
        return [
            1,
            '...',
            totalPages - 4,
            totalPages - 3,
            totalPages - 2,
            totalPages - 1,
            totalPages,
        ];
    }
    return [1, '...', page - 1, page, page + 1, '...', totalPages];
}

/** ‹ Previous  1 2 3 … 12  Next › — the one pagination bar used across the app. */
export function Pagination({
    page,
    totalPages,
    onChange,
    style,
}: {
    page: number;
    totalPages: number;
    onChange: (page: number) => void;
    style?: React.CSSProperties;
}) {
    const { t } = useTranslation();

    if (totalPages <= 1) return null;

    return (
        <PaginationBar style={style}>
            <PageNumberBtn
                type="button"
                $wide
                onClick={() => onChange(page - 1)}
                disabled={page <= 1}
            >
                ‹ {t('common.pagination.previous')}
            </PageNumberBtn>

            {getPaginationItems(page, totalPages).map((item, index) =>
                item === '...' ? (
                    <span
                        key={`ellipsis-${index}`}
                        style={{ padding: '0 4px' }}
                    >
                        ...
                    </span>
                ) : (
                    <PageNumberBtn
                        key={item}
                        type="button"
                        $active={item === page}
                        aria-current={item === page ? 'page' : undefined}
                        onClick={() => onChange(item)}
                    >
                        {item}
                    </PageNumberBtn>
                ),
            )}

            <PageNumberBtn
                type="button"
                $wide
                onClick={() => onChange(page + 1)}
                disabled={page >= totalPages}
            >
                {t('common.pagination.next')} ›
            </PageNumberBtn>
        </PaginationBar>
    );
}
