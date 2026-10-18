import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { FIELD_ORDER } from '@/lib/herbariumFields';
import type { CanonicalFieldKey } from '@/lib/herbariumFields';
import { useTranslation } from '@/lib/i18n';

type SheetFieldsFormProps = {
    values: Record<CanonicalFieldKey, string>;
    onChange: (key: CanonicalFieldKey, value: string) => void;
    disabled?: boolean;
    idPrefix?: string;
    excludeKeys?: CanonicalFieldKey[];
};

export function SheetFieldsForm({
    values,
    onChange,
    disabled,
    idPrefix = 'sheet-field',
    excludeKeys,
}: SheetFieldsFormProps) {
    const { t } = useTranslation();
    const fieldOrder = excludeKeys ? FIELD_ORDER.filter((key) => !excludeKeys.includes(key)) : FIELD_ORDER;

    return (
        <div className="grid gap-4 sm:grid-cols-2">
            {fieldOrder.map((key) => (
                <div key={key} className="flex flex-col gap-1.5">
                    <Label htmlFor={`${idPrefix}-${key}`}>{t(`annotate.fields.${key}`)}</Label>
                    <Input
                        id={`${idPrefix}-${key}`}
                        type={key === 'collection_date' ? 'date' : 'text'}
                        value={values[key]}
                        disabled={disabled}
                        onChange={(e) => onChange(key, e.target.value)}
                        className="dark:border-white/25 dark:bg-white/5"
                    />
                </div>
            ))}
        </div>
    );
}
