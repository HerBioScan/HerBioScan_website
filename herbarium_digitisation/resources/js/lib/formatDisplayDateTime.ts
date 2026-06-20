export function formatDisplayDateTime(value: string | number | Date) {
    const date = new Date(value);
    const months = [
        'jan',
        'feb',
        'mar',
        'apr',
        'may',
        'jun',
        'jul',
        'aug',
        'sep',
        'oct',
        'nov',
        'dec',
    ];

    const day = date.getDate();
    const month = months[date.getMonth()];
    const year = date.getFullYear();
    const hours24 = date.getHours();
    const hours12 = hours24 % 12 || 12;
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    const meridiem = hours24 >= 12 ? 'pm' : 'am';

    return `${day} ${month} ${year}, ${hours12}:${minutes}:${seconds} ${meridiem}`.toUpperCase();
}
