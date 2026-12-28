$mailChoice = Read-Host 'Email delivery: P for local preview, G for Gmail SMTP'
if ($mailChoice -match '^(G|g)$') {
    $env:ZERNO_MAIL_MODE = 'smtp'
    $env:ZERNO_MAIL_HOST = 'smtp.gmail.com'
    $env:ZERNO_MAIL_PORT = '587'
    $env:ZERNO_MAIL_OWNER_URL = 'http://127.0.0.1:5173/'
    do {
        $sender = (Read-Host 'Sender email only (example name@gmail.com)').Trim()
        $validSender = $sender -match '^[^@\s<>;,]+@[^@\s<>;,]+\.[a-z]{2,}$'
        if (!$validSender) { Write-Warning 'Enter a complete email address including @ and the domain.' }
    } until ($validSender)
    $env:ZERNO_MAIL_FROM = $sender
    $env:ZERNO_MAIL_USER = $env:ZERNO_MAIL_FROM
    do {
        $mailSecret = Read-Host 'Google app password (16 characters, hidden)' -AsSecureString
        try { $env:ZERNO_MAIL_PASSWORD = [Net.NetworkCredential]::new('', $mailSecret).Password -replace '\s','' }
        finally { $mailSecret.Dispose() }
        if ($env:ZERNO_MAIL_PASSWORD.Length -ne 16) { Write-Warning 'Check the 16-character Google app password.' }
    } until ($env:ZERNO_MAIL_PASSWORD.Length -eq 16)
} else {
    $env:ZERNO_MAIL_MODE = 'preview'
}
