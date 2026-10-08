import { Link, usePage, useForm } from '@inertiajs/react';
import { router } from '@inertiajs/react';
import {
    User,
    Mail,
    ShieldCheck,
    ShieldOff, Copy, RefreshCw,
    Camera,
    Save,
    ArrowLeft,
    Lock,
    LogOut,
    Moon,
    Sun,
    Building2,
    MapPin,
    Eye,
    EyeOff,
    Server,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { AppFooter } from '@/components/app-footer';
import { Button } from '@/components/ui/button';
import {
    Dialog,
    DialogTrigger,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
    DialogFooter,
    DialogClose,
} from '@/components/ui/dialog';
import { useChangeLocale } from '@/components/language-switcher';
import { SUPPORTED_LOCALES } from '@/hooks/use-locale';
import type {Locale} from '@/hooks/use-locale';
import { useServiceStatus } from '@/hooks/use-service-status';
import { formatDisplayDateTime } from '@/lib/formatDisplayDateTime';
import { useTranslation } from '@/lib/i18n';
import { passwordRequirements } from '@/lib/passwordUtils';
import {
    SERVICE_ICONS,
    SERVICE_ORDER,
    statusToneFor,
} from '@/lib/serviceStatus';
import {
    Card,
    LabelText,
    MutedText,
    PageContainer,
    PrimaryButton,
    StatusBadge,
    typography,
} from '@/styles/shared';

const PageWrapper = styled(PageContainer)`
    flex-direction: column;
    padding: 2.5rem 4rem;
    box-sizing: border-box;
`;

const ContentArea = styled.div`
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
`;

const ProfileFooter = styled(AppFooter)`
    margin-top: 2rem;
    padding-top: 1.25rem;
    padding-bottom: 0.25rem;
`;

const NavigationRow = styled.div`
    display: flex;
    justify-content: flex-start;
    margin-bottom: 0.5rem;
`;

const BackLink = styled(Link)`
    display: flex;
    align-items: center;
    gap: 8px;
    color: ${(props) => props.theme.accent};
    text-decoration: none;
    font-weight: ${typography.weights.extrabold};
    font-size: ${typography.sizes.labelSmall};
    text-transform: uppercase;
    letter-spacing: ${typography.letterSpacing.label};
    transition: color 0.2s;
    &:hover {
        color: ${(props) => props.theme.text};
    }
`;

const LayoutGrid = styled.div`
    display: grid;
    grid-template-columns: 320px 1fr;
    gap: 2.5rem;
    width: 100%;
    align-items: stretch;
`;

const GlassCard = styled(Card).attrs({
    $isColumn: true,
    $surface: 'card',
    $radius: '1.5rem',
    $padding: '3.5rem 2.5rem',
})`
    box-shadow: 0 10px 40px rgba(0, 0, 0, 0.02);
    height: 100%;
`;

const ResearcherCard = styled(GlassCard)`
    align-items: center;
    text-align: center;
    padding-top: 2rem;
    padding-bottom: 2rem;
`;

const SquircleAvatar = styled.div`
    width: 140px;
    height: 140px;
    background: ${(props) => props.theme.accent};
    border-radius: 45px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: ${typography.sizes.xlarge};
    font-weight: ${typography.weights.black};
    color: white;
    position: relative;
    margin-bottom: 0.35rem;
    box-shadow: 0 15px 30px rgba(74, 103, 65, 0.15);
`;

const CameraButton = styled.label`
    position: absolute;
    bottom: 2px;
    right: 2px;
    background: ${(props) => props.theme.text};
    color: ${(props) => props.theme.cardBg};
    padding: 10px;
    border-radius: 15px;
    border: 5px solid ${(props) => props.theme.cardBg};
    cursor: pointer;
    display: flex;
    transition: opacity 0.2s;
    &:hover {
        opacity: 0.8;
    }
`;

const IdentityFooter = styled.div`
    margin-top: auto;
    padding-top: 1.5rem;
    width: 100%;
    border-top: 1px solid ${(props) => props.theme.mutedText}20;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
`;

// Right-hand column: the profile form on top, a separate preferences card
// (language, appearance, service status — nothing profile-related) below it.
const RightColumn = styled.div`
    display: flex;
    flex-direction: column;
    gap: 2.5rem;
    width: 100%;
`;

const MainContentCard = styled(GlassCard)`
    width: 100%;
    height: auto;
    justify-content: space-between;
`;

const PreferencesCard = styled(GlassCard)`
    width: 100%;
    height: auto;
`;

const SectionHeader = styled.div`
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 2rem;
    &:not(:first-child) {
        margin-top: 3.5rem;
    }
    h3 {
        font-size: ${typography.sizes.bodyLarge};
        font-weight: ${typography.weights.black};
        color: ${(props) => props.theme.accent};
        text-transform: uppercase;
        letter-spacing: ${typography.letterSpacing.heading};
        margin: 0;
    }
`;

const FormGrid = styled.div`
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2rem;
`;

const InputGroup = styled.div`
    display: flex;
    flex-direction: column;
    gap: 10px;
    label {
        font-size: ${typography.sizes.labelSmall};
        font-weight: ${typography.weights.extrabold};
        color: ${(props) => props.theme.mutedText};
        text-transform: uppercase;
        letter-spacing: ${typography.letterSpacing.label};
    }
`;

const FieldWrapper = styled.div`
    position: relative;
    display: flex;
    align-items: center;
    svg {
        position: absolute;
        left: 18px;
        color: ${(props) => props.theme.accent};
        opacity: 0.6;
    }
`;

const EyeToggle = styled.button`
    position: absolute;
    right: 18px;
    background: none;
    border: none;
    cursor: pointer;
    padding: 0;
    color: ${(props) => props.theme.mutedText};
    display: flex;
    align-items: center;
    z-index: 1;

    svg {
        position: static;
        color: inherit;
        opacity: 1;
    }
`;

const Input = styled.input<{ $readOnly?: boolean }>`
    width: 100%;
    padding: 1.2rem 1.2rem 1.2rem 3.8rem;
    border-radius: 20px;
    background: ${(props) =>
        props.$readOnly
            ? props.theme.mutedText + '15'
            : props.theme.background + '80'};
    border: 2px solid transparent;
    font-weight: ${typography.weights.semibold};
    color: ${(props) =>
        props.$readOnly ? props.theme.mutedText : props.theme.text};
    font-size: ${typography.sizes.control};
    transition: all 0.2s ease;
    cursor: ${(props) => (props.$readOnly ? 'default' : 'text')};
    &:focus {
        outline: none;
        border-color: ${(props) =>
            props.$readOnly ? 'transparent' : props.theme.accent};
        background: ${(props) =>
            props.$readOnly
                ? props.theme.mutedText + '15'
                : props.theme.background};
    }
`;

const RequirementsList = styled.ul`
    list-style: none;
    padding: 0.6rem 0.8rem;
    margin: 0;
    background: ${(props) => props.theme.background};
    border-radius: 8px;
    font-size: ${typography.sizes.labelSmall};
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
`;

const Requirement = styled.li<{ $met: boolean }>`
    color: ${(props) =>
        props.$met ? props.theme.accent : props.theme.mutedText};
    &::before {
        content: '${(props) => (props.$met ? 'âœ“' : 'â—‹')}';
        margin-right: 0.4rem;
    }
`;

const ThemeToggle = styled.div`
    display: flex;
    background: ${(props) => props.theme.background}80;
    padding: 6px;
    border-radius: 18px;
    gap: 6px;
    border: 1px solid ${(props) => props.theme.mutedText}20;
`;

const ModeBtn = styled.button<{ active?: boolean }>`
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 12px;
    border-radius: 14px;
    border: none;
    font-weight: ${typography.weights.extrabold};
    font-size: ${typography.sizes.labelSmall};
    text-transform: uppercase;
    cursor: pointer;
    background: ${(props) =>
        props.active ? props.theme.cardBg : 'transparent'};
    color: ${(props) =>
        props.active ? props.theme.accent : props.theme.mutedText};
    box-shadow: ${(props) =>
        props.active ? '0 4px 12px rgba(0,0,0,0.06)' : 'none'};
`;

const SaveBtn = styled(PrimaryButton)`
    margin-top: 4rem;
    width: 100%;
    padding: 1.4rem;
    border-radius: 25px;
    font-weight: ${typography.weights.black};
    font-size: ${typography.sizes.control};
    text-transform: uppercase;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
`;

const ModalCancelBtn = styled.button`
    padding: 0.75rem 1.5rem;
    background: transparent;
    border: 1.5px solid ${(props) => props.theme.mutedText}60;
    border-radius: 20px;
    font-weight: ${typography.weights.bold};
    font-size: ${typography.sizes.labelSmall};
    color: ${(props) => props.theme.mutedText};
    cursor: pointer;
    transition: all 0.2s ease;

    &:hover {
        border-color: ${(props) => props.theme.mutedText};
        background: ${(props) => props.theme.mutedText}15;
    }
`;

const ModalSubmitBtn = styled.button`
    padding: 0.75rem 1.5rem;
    background: ${(props) => props.theme.secondaryGreen};
    color: white;
    border: none;
    border-radius: 20px;
    font-weight: ${typography.weights.extrabold};
    font-size: ${typography.sizes.labelSmall};
    text-transform: uppercase;
    cursor: pointer;
    transition: background 0.2s;

    &:hover:not(:disabled) {
        background: ${(props) => props.theme.accent};
    }

    &:disabled {
        opacity: 0.6;
        cursor: not-allowed;
    }
`;

const ChangePasswordBtn = styled.button`
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.9rem 1.8rem;
    background: transparent;
    color: ${(props) => props.theme.secondaryGreen};
    border: 1.5px solid ${(props) => props.theme.secondaryGreen};
    border-radius: 20px;
    font-weight: ${typography.weights.extrabold};
    font-size: ${typography.sizes.labelSmall};
    text-transform: uppercase;
    letter-spacing: 0.1em;
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;

    &:hover {
        background: ${(props) => props.theme.secondaryGreen};
        color: white;
    }
`;

const SecurityActions = styled.div`
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.875rem;
`;

const LogoutBtn = styled(Link)`
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 0.55rem 0.9rem;
    background: transparent;
    color: #dc2626;
    border: 1.5px solid #dc2626;
    border-radius: 20px;
    font-weight: ${typography.weights.extrabold};
    font-size: ${typography.sizes.labelSmall};
    text-transform: uppercase;
    letter-spacing: 0.1em;
    text-decoration: none;
    cursor: pointer;
    transition:
        background 0.2s,
        color 0.2s;

    &:hover {
        background: #dc2626;
        color: white;
    }
`;

const LastSyncText = styled.div`
    color: ${(props) => props.theme.mutedText};
    font-size: calc(${typography.sizes.small} - 0.125rem);
    font-weight: ${typography.weights.bold};
    text-transform: uppercase;
    white-space: nowrap;
`;

const RemovePhotoButton = styled.button`
    background: none;
    border: none;
    cursor: pointer;
    color: #dc2626;
    font-size: ${typography.sizes.labelTiny};
    font-weight: ${typography.weights.extrabold};
    text-transform: uppercase;
    letter-spacing: ${typography.letterSpacing.label};
    margin-top: 0.75rem;
    margin-bottom: 1rem;
    padding: 0;
    transition: color 0.2s ease;

    &:hover {
        color: #b91c1c;
        text-decoration: underline;
    }
`;

const StatusToolbar = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 0.75rem;
    margin-top: -1rem;
    margin-bottom: 1.5rem;
`;

const StatusMeta = styled.span`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.labelSmall};
    font-weight: 700;
`;

const StatusRefreshBtn = styled(ChangePasswordBtn)<{ $spinning?: boolean }>`
    svg {
        animation: ${(props) =>
            props.$spinning
                ? 'profile-status-spin 0.8s linear infinite'
                : 'none'};
    }

    @keyframes profile-status-spin {
        from {
            transform: rotate(0deg);
        }
        to {
            transform: rotate(360deg);
        }
    }
`;

const StatusGrid = styled.div`
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 1rem;
`;

const StatusCard = styled.div`
    background: ${(props) => props.theme.background}80;
    border: 1px solid ${(props) => props.theme.mutedText}15;
    border-radius: 16px;
    padding: 1rem 1.1rem;
    display: flex;
    flex-direction: column;
    gap: 0.65rem;
`;

const StatusCardTop = styled.div`
    display: flex;
    align-items: center;
    gap: 0.6rem;
    color: ${(props) => props.theme.accent};
`;

const StatusCardName = styled.span`
    color: ${(props) => props.theme.text};
    font-weight: 700;
    font-size: ${typography.sizes.small};
`;

const StatusCardBottom = styled.div`
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
`;

const StatusLatency = styled.span`
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.labelTiny};
`;

const StatusFooterNote = styled.p`
    margin: 1rem 0 0;
    color: ${(props) => props.theme.mutedText};
    font-size: ${typography.sizes.labelSmall};
    text-align: right;
`;

function TwoFactorSection({ twoFactorEnabled, twoFactorConfirmed }: {
    twoFactorEnabled: boolean;
    twoFactorConfirmed: boolean;
}) {
    const [qrSvg, setQrSvg] = useState<string | null>(null);
    const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
    const [confirmCode, setConfirmCode] = useState('');
    const [confirmError, setConfirmError] = useState('');
    const [showRecovery, setShowRecovery] = useState(false);
    const [loading, setLoading] = useState(false);

    // When 2FA is enabled but not yet confirmed, fetch the QR code
    useEffect(() => {
        if (!twoFactorEnabled && !twoFactorConfirmed) {
            // Check if password was just confirmed this session
            fetch('/profile/two-factor/password-confirmed')
                .then(r => r.json())
                .then(({ confirmed }) => {
                    if (confirmed) {
                        router.post('/profile/two-factor', {}, {
                            preserveScroll: true,
                        });
                    }
                });
        }
    }, []);
    
    useEffect(() => {
        if (twoFactorEnabled && !twoFactorConfirmed) {
            fetch('/profile/two-factor/qr')
                .then(r => r.json())
                .then(d => setQrSvg(d.svg));
        }
    }, [twoFactorEnabled, twoFactorConfirmed]);

    const handleEnable = () => {
        setLoading(true);
        router.post('/profile/two-factor', {}, {
            preserveScroll: true,
            onFinish: () => setLoading(false),
        });
    };

    const handleConfirm = () => {
        setConfirmError('');
        router.post('/profile/two-factor/confirm', { code: confirmCode }, {
            preserveScroll: true,
            onError: () => setConfirmError('Invalid code. Please try again.'),
            onSuccess: () => {
                setConfirmCode('');
                // Load recovery codes after confirming
                fetch('/profile/two-factor/recovery-codes')
                    .then(r => r.json())
                    .then(d => { setRecoveryCodes(d.codes); setShowRecovery(true); });
            },
        });
    };

    const handleDisable = () => {
        if (!confirm('Are you sure you want to disable two-factor authentication?')) return;
        router.delete('/profile/two-factor', {
            preserveScroll: true,
        });
    };

    const handleShowRecoveryCodes = () => {
        fetch('/profile/two-factor/recovery-codes')
            .then(r => r.json())
            .then(d => { setRecoveryCodes(d.codes); setShowRecovery(v => !v); });
    };

    // Status badge
    const statusColor = twoFactorConfirmed ? '#16a34a' : twoFactorEnabled ? '#d97706' : '#dc2626';
    const statusLabel = twoFactorConfirmed ? 'Enabled' : twoFactorEnabled ? 'Pending Setup' : 'Disabled';

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {/* Status badge */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <span style={{
                    background: statusColor + '20',
                    color: statusColor,
                    padding: '4px 14px',
                    borderRadius: '20px',
                    fontSize: '0.75rem',
                    fontWeight: 800,
                    textTransform: 'uppercase',
                    letterSpacing: '0.05em',
                }}>
                    {statusLabel}
                </span>
            </div>

            {/* Not enabled yet */}
            {!twoFactorEnabled && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                    <p style={{ fontSize: '0.85rem', color: '#64748b', margin: 0 }}>
                        Add an extra layer of security to your account using a TOTP app like Google Authenticator or Authy.
                    </p>
                    <ChangePasswordBtn type="button" onClick={handleEnable} disabled={loading} style={{ width: 'fit-content' }}>
                        <ShieldCheck size={15} />
                        {loading ? 'Enabling...' : 'Enable 2FA'}
                    </ChangePasswordBtn>
                </div>
            )}

            {/* Enabled but not confirmed — show QR */}
            {twoFactorEnabled && !twoFactorConfirmed && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <p style={{ fontSize: '0.85rem', color: '#64748b', margin: 0 }}>
                        Scan this QR code with your authenticator app, then enter the 6-digit code below to confirm.
                    </p>
                    {qrSvg && (
                        <div
                            style={{ background: 'white', padding: '1rem', borderRadius: '12px', width: 'fit-content', border: '1px solid #e2e8f0' }}
                            dangerouslySetInnerHTML={{ __html: qrSvg }}
                        />
                    )}
                    <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'flex-start', flexDirection: 'column' }}>
                        <InputGroup>
                            <label>Confirmation Code</label>
                            <FieldWrapper>
                                <ShieldCheck size={18} />
                                <Input
                                    value={confirmCode}
                                    onChange={e => setConfirmCode(e.target.value)}
                                    placeholder="Enter 6-digit code"
                                    maxLength={6}
                                    style={{ width: '220px' }}
                                />
                            </FieldWrapper>
                            {confirmError && <span style={{ color: 'red', fontSize: '0.75rem' }}>{confirmError}</span>}
                        </InputGroup>
                        <div style={{ display: 'flex', gap: '0.75rem' }}>
                            <ModalSubmitBtn type="button" onClick={handleConfirm}>
                                Confirm & Activate
                            </ModalSubmitBtn>
                            <ModalCancelBtn type="button" onClick={handleDisable}>
                                Cancel Setup
                            </ModalCancelBtn>
                        </div>
                    </div>
                </div>
            )}

            {/* Fully confirmed */}
            {twoFactorEnabled && twoFactorConfirmed && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                    <p style={{ fontSize: '0.85rem', color: '#64748b', margin: 0 }}>
                        Two-factor authentication is active. You'll be prompted for a code on each login.
                    </p>
                    <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                        <ChangePasswordBtn type="button" onClick={handleShowRecoveryCodes}>
                            <Copy size={15} />
                            {showRecovery ? 'Hide' : 'Show'} Recovery Codes
                        </ChangePasswordBtn>
                        <ChangePasswordBtn type="button" onClick={handleDisable} style={{ borderColor: '#dc2626', color: '#dc2626' }}>
                            <ShieldOff size={15} />
                            Disable 2FA
                        </ChangePasswordBtn>
                    </div>

                    {showRecovery && recoveryCodes.length > 0 && (
                        <div style={{
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            borderRadius: '12px',
                            padding: '1rem',
                            display: 'grid',
                            gridTemplateColumns: '1fr 1fr',
                            gap: '0.4rem',
                        }}>
                            {recoveryCodes.map((code, i) => (
                                <code key={i} style={{ fontSize: '0.8rem', fontFamily: 'monospace', color: '#334155' }}>
                                    {code}
                                </code>
                            ))}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

export default function ProfilePage() {
    const { props } = usePage();
    const { t } = useTranslation();
    const { locale, changeLocale } = useChangeLocale();
    const twoFactorEnabled = (props.twoFactorEnabled as boolean) ?? false;
    const twoFactorConfirmed = (props.twoFactorConfirmed as boolean) ?? false;
    const user = props.auth?.user;
    const homeHref = user?.role === 'admin' ? '/admin/admin_dashboard' : '/';
    const [darkMode, setDarkMode] = useState(
        document.documentElement.classList.contains('dark'),
    );
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [photoRemoved, setPhotoRemoved] = useState(false);
    const isVerified = !!user?.email_verified_at;

    const {
        services: serviceStatuses,
        loading: statusLoading,
        checked: statusChecked,
        lastCheckedAt: statusLastCheckedAt,
        refresh: refreshServiceStatus,
    } = useServiceStatus();

    const getInitials = (name: string) => {
        if (!name) return 'GU';
        const parts = name.trim().split(' ');
        if (parts.length === 1) return parts[0].substring(0, 2).toUpperCase();
        return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    };

    const initials = getInitials(user?.name || 'Guest User');

    const {
        data,
        setData,
        post,
        reset,
        processing,
        errors,
        setError,
        clearErrors,
    } = useForm<{
        name: string;
        email: string;
        current_password: string;
        password: string;
        password_confirmation: string;
        photo: File | null;
        remove_photo: boolean;
        locale: Locale;
    }>({
        name: user?.name || '',
        email: user?.email || '',
        current_password: '',
        password: '',
        password_confirmation: '',
        photo: null,
        remove_photo: false,
        locale: locale,
    });

    const [showCurrentPwd, setShowCurrentPwd] = useState(false);
    const [showNewPwd, setShowNewPwd] = useState(false);
    const [showConfirmPwd, setShowConfirmPwd] = useState(false);
    const [modalOpen, setModalOpen] = useState(false);
    const [passwordPending, setPasswordPending] = useState(false);

    const reqs = passwordRequirements(data.password);
    const allMet = Object.values(reqs).every(Boolean);

    const openModal = () => {
        clearErrors('current_password', 'password', 'password_confirmation');
        setModalOpen(true);
    };

    const cancelModal = () => {
        setModalOpen(false);
        reset('current_password', 'password', 'password_confirmation');
        setPasswordPending(false);
    };

    const confirmPasswordChange = () => {
        let valid = true;
        if (!data.current_password) {
            setError('current_password', 'Please enter your current password.');
            valid = false;
        }
        if (!allMet) {
            setError('password', 'Password does not meet all requirements.');
            valid = false;
        }
        if (data.password !== data.password_confirmation) {
            setError('password_confirmation', 'Passwords do not match.');
            valid = false;
        }
        if (data.password && data.password === data.current_password) {
            setError(
                'password',
                'New password must be different from your current password.',
            );
            valid = false;
        }
        if (!valid) return;
        setModalOpen(false);
        setPasswordPending(true);
    };

    const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            setData((prev) => ({ ...prev, photo: file, remove_photo: false }));
            setPreviewUrl(URL.createObjectURL(file));
            setPhotoRemoved(false);
        }
    };

    const handleRemovePhoto = () => {
        setPreviewUrl(null);
        setPhotoRemoved(true);
        setData((prev) => ({ ...prev, photo: null, remove_photo: true }));
    };

    const handleSave = (e: React.FormEvent) => {
        e.preventDefault();
        post('/profile', {
            preserveScroll: true,
            onSuccess: () => {
                reset('current_password', 'password', 'password_confirmation');
                setPasswordPending(false);
                alert('Profile Updated!');
            },
            onError: (errs) => {
                if (
                    errs.current_password ||
                    errs.password ||
                    errs.password_confirmation
                ) {
                    setModalOpen(true);
                }
            },
        });
    };

    const handleThemeChange = (isDark: boolean) => {
        const html = document.documentElement;
        if (isDark) {
            html.classList.add('dark');
            localStorage.setItem('appearance', 'dark');
        } else {
            html.classList.remove('dark');
            localStorage.setItem('appearance', 'light');
        }
        setDarkMode(isDark);
    };
    return (
        <PageWrapper>
            <ContentArea>
                <NavigationRow>
                    <BackLink href={homeHref}>
                        <ArrowLeft size={16} strokeWidth={3} />
                        {t('common.backToHome')}
                    </BackLink>
                </NavigationRow>

                <LayoutGrid>
                    <ResearcherCard>
                        <SquircleAvatar>
                            {!photoRemoved &&
                            (previewUrl || user?.profile_photo_url) ? (
                                <img
                                    src={
                                        previewUrl ??
                                        (user?.profile_photo_url as string)
                                    }
                                    alt={user?.name}
                                    style={{
                                        width: '100%',
                                        height: '100%',
                                        borderRadius: 'inherit',
                                        objectFit: 'cover',
                                    }}
                                />
                            ) : (
                                initials
                            )}
                            <CameraButton htmlFor="photo-upload">
                                <Camera size={20} />
                                <input
                                    id="photo-upload"
                                    type="file"
                                    accept="image/*"
                                    style={{ display: 'none' }}
                                    onChange={handlePhotoChange}
                                />
                            </CameraButton>
                        </SquircleAvatar>
                        {!photoRemoved &&
                            !!(previewUrl || user?.profile_photo_url) && (
                                <RemovePhotoButton
                                    type="button"
                                    onClick={handleRemovePhoto}
                                >
                                    {t('common.removePhoto')}
                                </RemovePhotoButton>
                            )}

                        <h2
                            style={{
                                margin: '1.25rem 0 0.5rem',
                                color: '#4a6741',
                                fontSize: typography.sizes.xlarge,
                                fontWeight: 900,
                            }}
                        >
                            {data.name || 'Guest User'}
                        </h2>
                        {/* <div
                            style={{
                                background: '#eef2f7',
                                padding: '6px 16px',
                                borderRadius: '30px',
                            }}
                        >
                            <p
                                style={{
                                    color: '#4a6741',
                                    fontSize: typography.sizes.small,
                                    fontWeight: 900,
                                    margin: 0,
                                    textTransform: 'uppercase',
                                    letterSpacing: '0.05em',
                                }}
                            >
                                #FDS-2026-RE01
                            </p>
                        </div> */}

                        <div
                            style={{
                                marginTop: '2.5rem',
                                width: '100%',
                                textAlign: 'left',
                            }}
                        >
                            {/* <p style={{ fontSize: typography.sizes.small, color: '#64748b', fontWeight: 800, textTransform: 'uppercase', marginBottom: '1.5rem', textAlign: 'center' }}>Affiliation</p> */}
                            <div
                                style={{
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '12px',
                                }}
                            >
                                <div
                                    style={{
                                        display: 'flex',
                                        gap: '12px',
                                        alignItems: 'center',
                                        color: '#475569',
                                    }}
                                >
                                    <Building2 size={16} color="#4a6741" />
                                    <span
                                        style={{
                                            fontSize: typography.sizes.small,
                                            fontWeight: 700,
                                        }}
                                    >
                                        Forest Department Sarawak
                                    </span>
                                </div>
                                <div
                                    style={{
                                        display: 'flex',
                                        gap: '12px',
                                        alignItems: 'center',
                                        color: '#475569',
                                    }}
                                >
                                    <MapPin size={16} color="#4a6741" />
                                    <span
                                        style={{
                                            fontSize: typography.sizes.small,
                                            fontWeight: 700,
                                        }}
                                    >
                                        Kuching, Malaysia
                                    </span>
                                </div>
                            </div>
                        </div>

                        <IdentityFooter>
                            {/* <AccountRow>
                                Account:
                                <StatusBubble isVerified={isVerified}>
                                    {isVerified ? 'Verified' : 'Unverified'}
                                </StatusBubble>
                            </AccountRow> */}
                            <LastSyncText>
                                {`Last Sync: ${formatDisplayDateTime(new Date())}`}
                            </LastSyncText>
                            <LogoutBtn href="/logout" method="post">
                                <LogOut size={15} />
                                {t('common.logout')}
                            </LogoutBtn>
                        </IdentityFooter>
                    </ResearcherCard>

                    <RightColumn>
                    <MainContentCard as="form" onSubmit={handleSave}>
                        <div>
                            <SectionHeader>
                                <User size={18} strokeWidth={3} />
                                <h3>{t('profile.personalInformation')}</h3>
                            </SectionHeader>
                            <FormGrid>
                                <InputGroup>
                                    <label>{t('profile.fullName')}</label>
                                    <FieldWrapper>
                                        <User size={18} />
                                        <Input
                                            value={data.name}
                                            onChange={(e) =>
                                                setData('name', e.target.value)
                                            }
                                            placeholder={t(
                                                'profile.fullNamePlaceholder',
                                            )}
                                        />
                                    </FieldWrapper>
                                    {errors.name && (
                                        <span
                                            style={{
                                                color: 'red',
                                                fontSize:
                                                    typography.sizes.small,
                                            }}
                                        >
                                            {errors.name}
                                        </span>
                                    )}
                                </InputGroup>

                                <InputGroup>
                                    <label>{t('profile.email')}</label>
                                    <FieldWrapper>
                                        <Mail size={18} />
                                        <Input
                                            value={data.email}
                                            readOnly
                                            $readOnly
                                            placeholder={t(
                                                'profile.emailPlaceholder',
                                            )}
                                        />
                                    </FieldWrapper>
                                </InputGroup>
                            </FormGrid>

                            <SectionHeader>
                                <ShieldCheck size={18} strokeWidth={3} />
                                <h3>{t('profile.accountDetails')}</h3>
                            </SectionHeader>
                            <FormGrid>
                                <InputGroup>
                                    <label>
                                        {t('profile.administrativeRole')}
                                    </label>
                                    <FieldWrapper>
                                        <ShieldCheck size={18} />
                                        <Input
                                            value={
                                                user?.role === 'admin'
                                                    ? t('profile.admin')
                                                    : t('profile.fdsStaff')
                                            }
                                            readOnly
                                            $readOnly
                                        />
                                    </FieldWrapper>
                                </InputGroup>
                            </FormGrid>

                            <SectionHeader>
                                <Lock size={18} strokeWidth={3} />
                                <h3>{t('profile.security')}</h3>
                            </SectionHeader>

                            <SecurityActions>
                                <Dialog
                                    open={modalOpen}
                                    onOpenChange={(open) => {
                                        if (!open) cancelModal();
                                    }}
                                >
                                    <DialogTrigger asChild>
                                        <ChangePasswordBtn
                                            type="button"
                                            onClick={openModal}
                                        >
                                            <Lock size={15} />
                                            {t('profile.changePassword')}
                                        </ChangePasswordBtn>
                                    </DialogTrigger>

                                    <DialogContent
                                        style={{ maxWidth: '480px' }}
                                    >
                                        <DialogHeader>
                                            <DialogTitle>
                                                {t('profile.changePassword')}
                                            </DialogTitle>
                                            <DialogDescription>
                                                {t(
                                                    'profile.changePasswordDesc',
                                                )}
                                            </DialogDescription>
                                        </DialogHeader>

                                        <div
                                            style={{
                                                display: 'flex',
                                                flexDirection: 'column',
                                                gap: '1.5rem',
                                                padding: '0.5rem 0',
                                            }}
                                        >
                                            <InputGroup>
                                                <label>
                                                    {t(
                                                        'profile.currentPassword',
                                                    )}
                                                </label>
                                                <FieldWrapper>
                                                    <Lock size={18} />
                                                    <Input
                                                        type={
                                                            showCurrentPwd
                                                                ? 'text'
                                                                : 'password'
                                                        }
                                                        value={
                                                            data.current_password
                                                        }
                                                        onChange={(e) =>
                                                            setData(
                                                                'current_password',
                                                                e.target.value,
                                                            )
                                                        }
                                                        placeholder={t(
                                                            'profile.currentPasswordPlaceholder',
                                                        )}
                                                        style={{
                                                            paddingRight:
                                                                '3rem',
                                                        }}
                                                    />
                                                    <EyeToggle
                                                        type="button"
                                                        onClick={() =>
                                                            setShowCurrentPwd(
                                                                (v) => !v,
                                                            )
                                                        }
                                                        aria-label={
                                                            showCurrentPwd
                                                                ? 'Hide'
                                                                : 'Show'
                                                        }
                                                    >
                                                        {showCurrentPwd ? (
                                                            <EyeOff size={16} />
                                                        ) : (
                                                            <Eye size={16} />
                                                        )}
                                                    </EyeToggle>
                                                </FieldWrapper>
                                                {errors.current_password && (
                                                    <span
                                                        style={{
                                                            color: 'red',
                                                            fontSize:
                                                                typography.sizes
                                                                    .small,
                                                        }}
                                                    >
                                                        {
                                                            errors.current_password
                                                        }
                                                    </span>
                                                )}
                                            </InputGroup>

                                            <InputGroup>
                                                <label>
                                                    {t('profile.newPassword')}
                                                </label>
                                                <FieldWrapper>
                                                    <Lock size={18} />
                                                    <Input
                                                        type={
                                                            showNewPwd
                                                                ? 'text'
                                                                : 'password'
                                                        }
                                                        value={data.password}
                                                        onChange={(e) =>
                                                            setData(
                                                                'password',
                                                                e.target.value,
                                                            )
                                                        }
                                                        placeholder={t(
                                                            'profile.newPasswordPlaceholder',
                                                        )}
                                                        style={{
                                                            paddingRight:
                                                                '3rem',
                                                        }}
                                                    />
                                                    <EyeToggle
                                                        type="button"
                                                        onClick={() =>
                                                            setShowNewPwd(
                                                                (v) => !v,
                                                            )
                                                        }
                                                        aria-label={
                                                            showNewPwd
                                                                ? 'Hide'
                                                                : 'Show'
                                                        }
                                                    >
                                                        {showNewPwd ? (
                                                            <EyeOff size={16} />
                                                        ) : (
                                                            <Eye size={16} />
                                                        )}
                                                    </EyeToggle>
                                                </FieldWrapper>
                                                {data.password.length > 0 &&
                                                    !allMet && (
                                                        <RequirementsList>
                                                            <Requirement
                                                                $met={
                                                                    reqs.minLength
                                                                }
                                                            >
                                                                At least 8
                                                                characters
                                                            </Requirement>
                                                            <Requirement
                                                                $met={
                                                                    reqs.hasUpper
                                                                }
                                                            >
                                                                At least one
                                                                uppercase letter
                                                            </Requirement>
                                                            <Requirement
                                                                $met={
                                                                    reqs.hasLower
                                                                }
                                                            >
                                                                At least one
                                                                lowercase letter
                                                            </Requirement>
                                                            <Requirement
                                                                $met={
                                                                    reqs.hasNumber
                                                                }
                                                            >
                                                                At least one
                                                                number
                                                            </Requirement>
                                                            <Requirement
                                                                $met={
                                                                    reqs.hasSymbol
                                                                }
                                                            >
                                                                At least one
                                                                special
                                                                character (e.g.
                                                                ! @ # $ % ^
                                                                &amp; * _ - + =
                                                                ?)
                                                            </Requirement>
                                                        </RequirementsList>
                                                    )}
                                                {errors.password && (
                                                    <span
                                                        style={{
                                                            color: 'red',
                                                            fontSize:
                                                                typography.sizes
                                                                    .small,
                                                        }}
                                                    >
                                                        {errors.password}
                                                    </span>
                                                )}
                                            </InputGroup>

                                            <InputGroup>
                                                <label>
                                                    {t(
                                                        'profile.confirmNewPassword',
                                                    )}
                                                </label>
                                                <FieldWrapper>
                                                    <Lock size={18} />
                                                    <Input
                                                        type={
                                                            showConfirmPwd
                                                                ? 'text'
                                                                : 'password'
                                                        }
                                                        value={
                                                            data.password_confirmation
                                                        }
                                                        onChange={(e) =>
                                                            setData(
                                                                'password_confirmation',
                                                                e.target.value,
                                                            )
                                                        }
                                                        placeholder={t(
                                                            'profile.confirmNewPasswordPlaceholder',
                                                        )}
                                                        style={{
                                                            paddingRight:
                                                                '3rem',
                                                        }}
                                                    />
                                                    <EyeToggle
                                                        type="button"
                                                        onClick={() =>
                                                            setShowConfirmPwd(
                                                                (v) => !v,
                                                            )
                                                        }
                                                        aria-label={
                                                            showConfirmPwd
                                                                ? 'Hide'
                                                                : 'Show'
                                                        }
                                                    >
                                                        {showConfirmPwd ? (
                                                            <EyeOff size={16} />
                                                        ) : (
                                                            <Eye size={16} />
                                                        )}
                                                    </EyeToggle>
                                                </FieldWrapper>
                                                {errors.password_confirmation && (
                                                    <span
                                                        style={{
                                                            color: 'red',
                                                            fontSize:
                                                                typography.sizes
                                                                    .small,
                                                        }}
                                                    >
                                                        {
                                                            errors.password_confirmation
                                                        }
                                                    </span>
                                                )}
                                            </InputGroup>
                                        </div>

                                        <DialogFooter
                                            style={{ gap: '0.75rem' }}
                                        >
                                            <DialogClose asChild>
                                                <ModalCancelBtn
                                                    type="button"
                                                    onClick={cancelModal}
                                                >
                                                    {t('common.cancel')}
                                                </ModalCancelBtn>
                                            </DialogClose>
                                            <ModalSubmitBtn
                                                type="button"
                                                onClick={confirmPasswordChange}
                                            >
                                                {t('common.confirm')}
                                            </ModalSubmitBtn>
                                        </DialogFooter>
                                    </DialogContent>
                                </Dialog>
                            </SecurityActions>
                            <div style={{ marginTop: '2rem' }}>
                                <SectionHeader>
                                    <ShieldCheck size={18} strokeWidth={3} />
                                    <h3>{t('profile.twoFactorAuth')}</h3>
                                </SectionHeader>
                                <TwoFactorSection
                                    twoFactorEnabled={twoFactorEnabled}
                                    twoFactorConfirmed={twoFactorConfirmed}
                                />
                            </div>
                            {passwordPending && (
                                <p
                                    style={{
                                        fontSize: typography.sizes.small,
                                        fontWeight: 700,
                                        marginTop: '0.6rem',
                                        color: '#4a6741',
                                    }}
                                >
                                    Password change pending — click Save
                                    Changes to apply.
                                </p>
                            )}
                        </div>

                        <SaveBtn type="submit" disabled={processing}>
                            <Save size={20} />
                            {processing
                                ? t('common.saving')
                                : t('common.saveChanges')}
                        </SaveBtn>
                    </MainContentCard>

                    <PreferencesCard>
                        <div>
                            <SectionHeader>
                                <Sun size={18} strokeWidth={3} />
                                <h3>{t('profile.appearance')}</h3>
                            </SectionHeader>
                            <FormGrid>
                                <InputGroup>
                                    <label>
                                        {t('profile.preferredLanguage')}
                                    </label>
                                    <ThemeToggle>
                                        {SUPPORTED_LOCALES.map((code) => (
                                            <ModeBtn
                                                key={code}
                                                type="button"
                                                active={locale === code}
                                                onClick={() => {
                                                    setData('locale', code);
                                                    changeLocale(code);
                                                }}
                                            >
                                                {
                                                    {
                                                        en: 'EN',
                                                        zh: '中文',
                                                        ms: 'BM',
                                                    }[code]
                                                }
                                            </ModeBtn>
                                        ))}
                                    </ThemeToggle>
                                </InputGroup>

                                <InputGroup>
                                    <label>{t('profile.displayMode')}</label>
                                    <ThemeToggle>
                                        <ModeBtn
                                            type="button"
                                            active={!darkMode}
                                            onClick={() =>
                                                handleThemeChange(false)
                                            }
                                        >
                                            <Sun size={14} strokeWidth={3} />{' '}
                                            {t('profile.light')}
                                        </ModeBtn>
                                        <ModeBtn
                                            type="button"
                                            active={darkMode}
                                            onClick={() =>
                                                handleThemeChange(true)
                                            }
                                        >
                                            <Moon size={14} strokeWidth={3} />{' '}
                                            {t('profile.dark')}
                                        </ModeBtn>
                                    </ThemeToggle>
                                </InputGroup>
                            </FormGrid>

                            <div style={{ marginTop: '2rem' }}>
                                <SectionHeader>
                                    <Server size={18} strokeWidth={3} />
                                    <h3>{t('dashboard.serviceStatus.title')}</h3>
                                </SectionHeader>
                                <p
                                    style={{
                                        fontSize: '0.85rem',
                                        color: '#64748b',
                                        margin: '-1.25rem 0 1.5rem',
                                    }}
                                >
                                    {t('dashboard.serviceStatus.subtitle')}
                                </p>

                                <StatusToolbar>
                                    <StatusMeta>
                                        {statusChecked
                                            ? t(
                                                  'dashboard.serviceStatus.summary',
                                                  {
                                                      online: serviceStatuses.filter(
                                                          (s) =>
                                                              s.status ===
                                                              'online',
                                                      ).length,
                                                      total: SERVICE_ORDER.length,
                                                  },
                                              )
                                            : t(
                                                  'dashboard.serviceStatus.pending',
                                              )}
                                    </StatusMeta>
                                    <StatusRefreshBtn
                                        type="button"
                                        onClick={refreshServiceStatus}
                                        disabled={statusLoading}
                                        $spinning={statusLoading}
                                    >
                                        <RefreshCw size={15} />
                                        {statusLoading
                                            ? t(
                                                  'dashboard.serviceStatus.refreshing',
                                              )
                                            : t(
                                                  'dashboard.serviceStatus.refresh',
                                              )}
                                    </StatusRefreshBtn>
                                </StatusToolbar>

                                <StatusGrid>
                                    {SERVICE_ORDER.map((key) => {
                                        const service = serviceStatuses.find(
                                            (s) => s.key === key,
                                        );
                                        const status = statusChecked
                                            ? (service?.status ?? 'offline')
                                            : 'checking';
                                        const Icon = SERVICE_ICONS[key];

                                        return (
                                            <StatusCard key={key}>
                                                <StatusCardTop>
                                                    <Icon size={18} />
                                                    <StatusCardName>
                                                        {t(
                                                            `dashboard.serviceStatus.services.${key}`,
                                                        )}
                                                    </StatusCardName>
                                                </StatusCardTop>
                                                <StatusCardBottom>
                                                    <StatusBadge
                                                        $inline
                                                        $tone={statusToneFor(
                                                            status,
                                                        )}
                                                    >
                                                        {t(
                                                            `dashboard.serviceStatus.status.${status}`,
                                                        )}
                                                    </StatusBadge>
                                                    {status === 'online' &&
                                                        service?.latency_ms !=
                                                            null && (
                                                            <StatusLatency>
                                                                {
                                                                    service.latency_ms
                                                                }{' '}
                                                                ms
                                                            </StatusLatency>
                                                        )}
                                                </StatusCardBottom>
                                            </StatusCard>
                                        );
                                    })}
                                </StatusGrid>

                                {statusLastCheckedAt && (
                                    <StatusFooterNote>
                                        {t(
                                            'dashboard.serviceStatus.lastChecked',
                                            {
                                                time: statusLastCheckedAt.toLocaleTimeString(),
                                            },
                                        )}
                                    </StatusFooterNote>
                                )}
                            </div>
                        </div>
                    </PreferencesCard>
                    </RightColumn>
                </LayoutGrid>
            </ContentArea>
            <ProfileFooter />
        </PageWrapper>
    );
}
