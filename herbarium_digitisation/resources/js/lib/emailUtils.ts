const COMMON_DOMAINS = [
    'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com',
    'icloud.com', 'live.com', 'msn.com', 'aol.com',
    'protonmail.com', 'mail.com',
];

function levenshtein(a: string, b: string): number {
    const dp: number[][] = [];
    for (let i = 0; i <= a.length; i++) {
        dp[i] = [i];
        for (let j = 1; j <= b.length; j++) {
            dp[i][j] = i === 0 ? j
                : a[i - 1] === b[j - 1] ? dp[i - 1][j - 1]
                : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
        }
    }
    return dp[a.length][b.length];
}

export function suggestedDomain(domain: string): string | null {
    const lower = domain.toLowerCase();
    if (COMMON_DOMAINS.includes(lower)) return null;
    for (const known of COMMON_DOMAINS) {
        if (levenshtein(lower, known) <= 2) return known;
    }
    return null;
}
