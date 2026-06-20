export function passwordRequirements(password: string) {
    return {
        minLength: password.length >= 8,
        maxLength: password.length <= 72,
        hasUpper:  /[A-Z]/.test(password),
        hasLower:  /[a-z]/.test(password),
        hasNumber: /[0-9]/.test(password),
        hasSymbol: /[^A-Za-z0-9]/.test(password),
    };
}
