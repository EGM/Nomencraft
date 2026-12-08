<#
.SYNOPSIS
    Saves .xlsx and .pdf attachments from Eurofins report mail into filesIN.

.DESCRIPTION
    Talks to the already-running Outlook profile through COM. Only the folders you
    name are opened, so RSS Feeds, public folders, SharePoint lists and the online
    archive are never crawled. Matching is done with an Outlook Restrict filter on
    the subject, and the sender address is read from the message property
    PR_SMTP_ADDRESS, so the address book is never resolved (that lookup is what
    makes Outlook appear to hang).

    The same deliverable found in several folders is saved once, keyed on
    subject + file name. Nothing is moved, deleted or marked read.

.PARAMETER Destination
    Folder that receives the files. Defaults to filesIN next to this script
    and is created when missing.

.PARAMETER Folders
    Folder paths below the mailbox root, for example 'Lab Email\Results'.
    A leading store name is accepted too.

.PARAMETER SenderContains
    Text the sender SMTP address must contain.

.PARAMETER SubjectContains
    Text the subject must contain. The job number after it may differ per mail.

.PARAMETER Extensions
    File extensions to save, including the dot.

.PARAMETER Days
    Scan only mail received in the last N days. 0 scans everything.

.PARAMETER Recurse
    Also scan every subfolder of each named folder.

.PARAMETER DryRun
    Report what would be saved without writing anything.

.PARAMETER LogPath
    Optional text file that receives the run summary and the saved file list.

.EXAMPLE
    .\Fetch-LabAttachments.ps1 -DryRun -Folders 'Lab Email\Results'

.EXAMPLE
    .\Fetch-LabAttachments.ps1

.EXAMPLE
    .\Fetch-LabAttachments.ps1 -Folders 'Lab Email\Results' -Recurse -Days 30
#>
[CmdletBinding()]
param(
    [string]   $Destination = '',
    [string[]] $Folders = @('Lab Email\Results', 'Lab Email\Results-Staging', 'Inbox', 'Deleted Items'),
    [string]   $SenderContains = 'TALS@reports.et.eurofinsus.com',
    [string]   $SubjectContains = 'Eurofins Drinking Water and Wastewater Southeast, LLC report and EDD deliverables for job',
    [string[]] $Extensions = @('.xlsx', '.pdf'),
    [int]      $Days = 0,
    [switch]   $Recurse,
    [switch]   $DryRun,
    [string]   $LogPath
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'Continue'

# Resolved here because $PSScriptRoot is not filled in for param defaults.
if ([string]::IsNullOrWhiteSpace($Destination)) {
    $scriptRoot = $PSScriptRoot
    if ([string]::IsNullOrWhiteSpace($scriptRoot)) { $scriptRoot = (Get-Location).Path }
    $Destination = Join-Path -Path $scriptRoot -ChildPath 'filesIN'
}

$script:ImageExts = @('.png', '.jpg', '.jpeg', '.gif', '.bmp', '.tif', '.tiff', '.emf', '.wmf')
$script:Seen = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
$script:Saved = New-Object 'System.Collections.Generic.List[string]'
$script:Failures = New-Object 'System.Collections.Generic.List[string]'
$script:Duplicates = 0
$script:Matches = 0

function Get-OutlookInstance {
    # Prefer the running Outlook so the user's session is not disturbed.
    try {
        return [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application')
    } catch {
        return New-Object -ComObject Outlook.Application
    }
}

function Find-ChildFolder {
    param($Parent, [string]$Name)
    foreach ($child in $Parent.Folders) {
        if ($child.Name -ieq $Name) { return $child }
    }
    return $null
}

function Resolve-MailFolder {
    param($Namespace, [string]$Path)

    $segments = @($Path -split '\\' | Where-Object { $_ -ne '' })
    if ($segments.Count -eq 0) { return $null }

    foreach ($store in $Namespace.Folders) {
        $current = $store
        $start = 0
        if ($store.Name -ieq $segments[0] -and $segments.Count -gt 1) { $start = 1 }

        $found = $true
        for ($i = $start; $i -lt $segments.Count; $i++) {
            $next = Find-ChildFolder -Parent $current -Name $segments[$i]
            if ($null -eq $next) { $found = $false; break }
            $current = $next
        }
        if ($found) { return $current }
    }
    return $null
}

function Get-FolderTree {
    param($Folder)
    $list = New-Object 'System.Collections.Generic.List[object]'
    $stack = New-Object 'System.Collections.Stack'
    $stack.Push($Folder)
    while ($stack.Count -gt 0) {
        $current = $stack.Pop()
        $list.Add($current)
        try {
            foreach ($child in $current.Folders) { $stack.Push($child) }
        } catch { }
    }
    return $list
}

function Get-SenderSmtpAddress {
    param($Mail)
    $smtp = $null
    try {
        $smtp = $Mail.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x39FE001F')
    } catch { }
    if ([string]::IsNullOrWhiteSpace([string]$smtp)) {
        try { $smtp = $Mail.SenderEmailAddress } catch { }
    }
    return [string]$smtp
}

function Test-HasContentId {
    param($Attachment)
    try {
        $id = $Attachment.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x3712001F')
        return -not [string]::IsNullOrWhiteSpace([string]$id)
    } catch {
        return $false
    }
}

function Get-SafeFileName {
    param([string]$FileName)
    $name = $FileName
    foreach ($c in [IO.Path]::GetInvalidFileNameChars()) {
        $name = $name.Replace([string]$c, '_')
    }
    $name = $name.Trim()
    if ([string]::IsNullOrWhiteSpace($name)) { $name = 'attachment' }
    return $name
}

function Get-UniquePath {
    param([string]$Folder, [string]$FileName)
    $base = [IO.Path]::GetFileNameWithoutExtension($FileName)
    $ext = [IO.Path]::GetExtension($FileName)
    $path = Join-Path -Path $Folder -ChildPath $FileName
    $n = 2
    while (Test-Path -LiteralPath $path) {
        $path = Join-Path -Path $Folder -ChildPath ('{0} ({1}){2}' -f $base, $n, $ext)
        $n++
    }
    return $path
}

function Export-FolderAttachments {
    param($Folder, [string]$Label)

    $items = $null
    try {
        $items = $Folder.Items
    } catch {
        Write-Warning ("Cannot open {0}: {1}" -f $Label, $_.Exception.Message)
        return
    }

    # Narrow the candidate set before touching any message property.
    $filter = '@SQL="urn:schemas:httpmail:subject" LIKE ''%' + $SubjectContains.Replace("'", "''") + '%'''
    $candidates = $items
    try { $candidates = $items.Restrict($filter) } catch { }
    if ($null -eq $candidates) { $candidates = $items }

    $count = 0
    try { $count = [int]$candidates.Count } catch {
        Write-Warning ("Cannot read {0}: {1}" -f $Label, $_.Exception.Message)
        return
    }
    Write-Host ("{0}: {1} candidate mail" -f $Label, $count)

    for ($i = 1; $i -le $count; $i++) {
        $mail = $null
        try { $mail = $candidates.Item($i) } catch { continue }
        if ($null -eq $mail) { continue }

        $subject = ''
        try { $subject = [string]$mail.Subject } catch { continue }
        if ($subject.IndexOf($SubjectContains, [StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }

        $smtp = Get-SenderSmtpAddress -Mail $mail
        if ($smtp.IndexOf($SenderContains, [StringComparison]::OrdinalIgnoreCase) -lt 0) { continue }

        if ($Days -gt 0) {
            try {
                if ($mail.ReceivedTime -lt (Get-Date).AddDays(-$Days)) { continue }
            } catch { }
        }

        $script:Matches++

        $attachments = $null
        try { $attachments = $mail.Attachments } catch { continue }
        $attCount = 0
        try { $attCount = [int]$attachments.Count } catch { $attCount = 0 }

        for ($a = 1; $a -le $attCount; $a++) {
            $att = $null
            try { $att = $attachments.Item($a) } catch { continue }
            if ($null -eq $att) { continue }

            $name = ''
            try { $name = [string]$att.FileName } catch { $name = '' }
            if ([string]::IsNullOrWhiteSpace($name)) { continue }

            $ext = [IO.Path]::GetExtension($name).ToLowerInvariant()
            if ($Extensions -notcontains $ext) { continue }
            if ($script:ImageExts -contains $ext -and (Test-HasContentId -Attachment $att)) { continue }

            $key = $subject + '|' + $name
            if (-not $script:Seen.Add($key)) {
                $script:Duplicates++
                continue
            }

            $target = Get-UniquePath -Folder $Destination -FileName (Get-SafeFileName $name)

            if ($DryRun) {
                Write-Host ("  would save {0}" -f (Split-Path -Leaf $target))
                $script:Saved.Add($target)
                continue
            }

            try {
                $att.SaveAsFile($target)
                $script:Saved.Add($target)
                Write-Host ("  saved {0}" -f (Split-Path -Leaf $target))
            } catch {
                $script:Failures.Add(('{0} / {1} : {2}' -f $subject, $name, $_.Exception.Message))
            }
        }
    }
}

# --- main -------------------------------------------------------------------

$outlook = Get-OutlookInstance
$namespace = $outlook.GetNamespace('MAPI')

if (-not $DryRun) {
    if (-not (Test-Path -LiteralPath $Destination)) {
        New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    }
    $probe = Join-Path -Path $Destination -ChildPath '~nomencraft-probe.tmp'
    try {
        Set-Content -LiteralPath $probe -Value 'probe' -Encoding ASCII
        Remove-Item -LiteralPath $probe -Force
    } catch {
        throw ("Destination is not writable: {0} ({1})" -f $Destination, $_.Exception.Message)
    }
}

Write-Host ("Destination : {0}" -f $Destination)
if ($DryRun) { Write-Host 'Mode        : dry run, nothing is written' }

foreach ($folderPath in $Folders) {
    $folder = $null
    try {
        $folder = Resolve-MailFolder -Namespace $namespace -Path $folderPath
    } catch {
        Write-Warning ("Lookup failed for {0}: {1}" -f $folderPath, $_.Exception.Message)
        continue
    }
    if ($null -eq $folder) {
        Write-Warning ("Folder not found: {0}" -f $folderPath)
        continue
    }

    if ($Recurse) {
        foreach ($sub in (Get-FolderTree -Folder $folder)) {
            Export-FolderAttachments -Folder $sub -Label ($folderPath + ' -> ' + $sub.Name)
        }
    } else {
        Export-FolderAttachments -Folder $folder -Label $folderPath
    }
}

$summary = New-Object 'System.Collections.Generic.List[string]'
$summary.Add('')
$summary.Add('AttachmentFetcher (PowerShell)')
$summary.Add(('-' * 30))
$summary.Add(('Matching mail  : {0}' -f $script:Matches))
$summary.Add(('Files saved    : {0}' -f $script:Saved.Count))
if ($script:Duplicates -gt 0) {
    $summary.Add(('Duplicates     : {0}' -f $script:Duplicates))
}
$summary.Add(('Destination    : {0}' -f $Destination))
if ($script:Failures.Count -gt 0) {
    $summary.Add(('Failures       : {0}' -f $script:Failures.Count))
    foreach ($failure in $script:Failures) { $summary.Add('  ' + $failure) }
}
foreach ($line in $summary) { Write-Host $line }

if ($LogPath) {
    $log = New-Object 'System.Collections.Generic.List[string]'
    foreach ($line in $summary) { $log.Add($line) }
    if ($script:Saved.Count -gt 0) {
        $log.Add('')
        $log.Add('Saved:')
        foreach ($file in $script:Saved) { $log.Add('  ' + $file) }
    }
    Set-Content -LiteralPath $LogPath -Value $log -Encoding UTF8
    Write-Host ('Log written    : {0}' -f $LogPath)
}

# SIG # Begin signature block
# MIIcAgYJKoZIhvcNAQcCoIIb8zCCG+8CAQExDzANBglghkgBZQMEAgEFADB5Bgor
# BgEEAYI3AgEEoGswaTA0BgorBgEEAYI3AgEeMCYCAwEAAAQQH8w7YFlLCE63JNLG
# KX7zUQIBAAIBAAIBAAIBAAIBADAxMA0GCWCGSAFlAwQCAQUABCBqzV5ecrdMt/I7
# WKDSoGd4tIfYHEjjqKjZWrA+um+p7KCCFkowggMMMIIB9KADAgECAhAliwqEu2xX
# vEydEBm6DP66MA0GCSqGSIb3DQEBCwUAMB4xHDAaBgNVBAMME015UG93ZXJTaGVs
# bFNpZ25pbmcwHhcNMjYxMjA4MTMyMTU0WhcNMjcxMjA4MTM0MTU0WjAeMRwwGgYD
# VQQDDBNNeVBvd2VyU2hlbGxTaWduaW5nMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8A
# MIIBCgKCAQEA0/aQivKeQZM9CzDrJ6ThVAq6Wn2ZAqi13krzeS2jZFwB/Urb1r9L
# bjrk1EMLyLdN9Q8e1iPExwKH98zWq47bPc6Ve5fe61/NxoYbhL8H8f0r0xg5Hb+6
# xA6FP76bQQbhnEKWFD5D2ngkmwRVXkwsD0LF5zN2B0GWcXDcAmK3cul/bi8BBI3W
# UOjV6rlES3tvtrEvrLqnoLKyWNr/cj878BpamU14kE7osnz8BMFGeOy2gNu4348+
# 74n1FRiw6TOPKYceEfifFOuU3qrPDd1kjs2H+YxzCHaA60o1s9hAao25ZA+Y7bFt
# rVXNEi4PVz9XPUj+9O3BELVnWpjaKG5R9QIDAQABo0YwRDAOBgNVHQ8BAf8EBAMC
# B4AwEwYDVR0lBAwwCgYIKwYBBQUHAwMwHQYDVR0OBBYEFM/LJ8Dl/IUxI/bxNeu9
# 2719o8coMA0GCSqGSIb3DQEBCwUAA4IBAQBRk0J7evlI1AL44v7uyFybcwIT8fmy
# n6JPWi6crrqtNAiL/CuBWw0Aar/u6nhR+ym2w/cykCn4XgyScH7WZZyEK5C3lLlm
# IYerYZl6Rs9zdaOlJqDsH4l9kK6GqH9WFGKzEGpDMW9c3dCdjxpRjrv6DNljPVMf
# JBQ0SYU0wdJZuCAt1M1KqMUM4MBAyykLOhjV9dEV43BKClcJVmg3okGnBkO17gtL
# mtn42+jZrlna2ggqJ5pwHSlg2M5TB8HPAOu8AqZiarmeQYs2qF3Eog+Ah13kfn+l
# 8n1S9hSSiKFbYYkSD7DblhjrBcigO/wJGS3LgoOkB7you7mHDeylUtF3MIIFjTCC
# BHWgAwIBAgIQDpsYjvnQLefv21DiCEAYWjANBgkqhkiG9w0BAQwFADBlMQswCQYD
# VQQGEwJVUzEVMBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3d3cuZGln
# aWNlcnQuY29tMSQwIgYDVQQDExtEaWdpQ2VydCBBc3N1cmVkIElEIFJvb3QgQ0Ew
# HhcNMjIwODAxMDAwMDAwWhcNMzExMTA5MjM1OTU5WjBiMQswCQYDVQQGEwJVUzEV
# MBMGA1UEChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3d3cuZGlnaWNlcnQuY29t
# MSEwHwYDVQQDExhEaWdpQ2VydCBUcnVzdGVkIFJvb3QgRzQwggIiMA0GCSqGSIb3
# DQEBAQUAA4ICDwAwggIKAoICAQC/5pBzaN675F1KPDAiMGkz7MKnJS7JIT3yithZ
# wuEppz1Yq3aaza57G4QNxDAf8xukOBbrVsaXbR2rsnnyyhHS5F/WBTxSD1Ifxp4V
# pX6+n6lXFllVcq9ok3DCsrp1mWpzMpTREEQQLt+C8weE5nQ7bXHiLQwb7iDVySAd
# YyktzuxeTsiT+CFhmzTrBcZe7FsavOvJz82sNEBfsXpm7nfISKhmV1efVFiODCu3
# T6cw2Vbuyntd463JT17lNecxy9qTXtyOj4DatpGYQJB5w3jHtrHEtWoYOAMQjdjU
# N6QuBX2I9YI+EJFwq1WCQTLX2wRzKm6RAXwhTNS8rhsDdV14Ztk6MUSaM0C/CNda
# SaTC5qmgZ92kJ7yhTzm1EVgX9yRcRo9k98FpiHaYdj1ZXUJ2h4mXaXpI8OCiEhtm
# mnTK3kse5w5jrubU75KSOp493ADkRSWJtppEGSt+wJS00mFt6zPZxd9LBADMfRyV
# w4/3IbKyEbe7f/LVjHAsQWCqsWMYRJUadmJ+9oCw++hkpjPRiQfhvbfmQ6QYuKZ3
# AeEPlAwhHbJUKSWJbOUOUlFHdL4mrLZBdd56rF+NP8m800ERElvlEFDrMcXKchYi
# Cd98THU/Y+whX8QgUWtvsauGi0/C1kVfnSD8oR7FwI+isX4KJpn15GkvmB0t9dmp
# sh3lGwIDAQABo4IBOjCCATYwDwYDVR0TAQH/BAUwAwEB/zAdBgNVHQ4EFgQU7Nfj
# gtJxXWRM3y5nP+e6mK4cD08wHwYDVR0jBBgwFoAUReuir/SSy4IxLVGLp6chnfNt
# yA8wDgYDVR0PAQH/BAQDAgGGMHkGCCsGAQUFBwEBBG0wazAkBggrBgEFBQcwAYYY
# aHR0cDovL29jc3AuZGlnaWNlcnQuY29tMEMGCCsGAQUFBzAChjdodHRwOi8vY2Fj
# ZXJ0cy5kaWdpY2VydC5jb20vRGlnaUNlcnRBc3N1cmVkSURSb290Q0EuY3J0MEUG
# A1UdHwQ+MDwwOqA4oDaGNGh0dHA6Ly9jcmwzLmRpZ2ljZXJ0LmNvbS9EaWdpQ2Vy
# dEFzc3VyZWRJRFJvb3RDQS5jcmwwEQYDVR0gBAowCDAGBgRVHSAAMA0GCSqGSIb3
# DQEBDAUAA4IBAQBwoL9DXFXnOF+go3QbPbYW1/e/Vwe9mqyhhyzshV6pGrsi+Ica
# aVQi7aSId229GhT0E0p6Ly23OO/0/4C5+KH38nLeJLxSA8hO0Cre+i1Wz/n096ww
# epqLsl7Uz9FDRJtDIeuWcqFItJnLnU+nBgMTdydE1Od/6Fmo8L8vC6bp8jQ87PcD
# x4eo0kxAGTVGamlUsLihVo7spNU96LHc/RzY9HdaXFSMb++hUD38dglohJ9vytsg
# jTVgHAIDyyCwrFigDkBjxZgiwbJZ9VVrzyerbHbObyMt9H5xaiNrIv8SuFQtJ37Y
# OtnwtoeW/VvRXKwYw02fc7cBqZ9Xql4o4rmUMIIGtDCCBJygAwIBAgIQDcesVwX/
# IZkuQEMiDDpJhjANBgkqhkiG9w0BAQsFADBiMQswCQYDVQQGEwJVUzEVMBMGA1UE
# ChMMRGlnaUNlcnQgSW5jMRkwFwYDVQQLExB3d3cuZGlnaWNlcnQuY29tMSEwHwYD
# VQQDExhEaWdpQ2VydCBUcnVzdGVkIFJvb3QgRzQwHhcNMjUwNTA3MDAwMDAwWhcN
# MzgwMTE0MjM1OTU5WjBpMQswCQYDVQQGEwJVUzEXMBUGA1UEChMORGlnaUNlcnQs
# IEluYy4xQTA/BgNVBAMTOERpZ2lDZXJ0IFRydXN0ZWQgRzQgVGltZVN0YW1waW5n
# IFJTQTQwOTYgU0hBMjU2IDIwMjUgQ0ExMIICIjANBgkqhkiG9w0BAQEFAAOCAg8A
# MIICCgKCAgEAtHgx0wqYQXK+PEbAHKx126NGaHS0URedTa2NDZS1mZaDLFTtQ2oR
# jzUXMmxCqvkbsDpz4aH+qbxeLho8I6jY3xL1IusLopuW2qftJYJaDNs1+JH7Z+Qd
# SKWM06qchUP+AbdJgMQB3h2DZ0Mal5kYp77jYMVQXSZH++0trj6Ao+xh/AS7sQRu
# QL37QXbDhAktVJMQbzIBHYJBYgzWIjk8eDrYhXDEpKk7RdoX0M980EpLtlrNyHw0
# Xm+nt5pnYJU3Gmq6bNMI1I7Gb5IBZK4ivbVCiZv7PNBYqHEpNVWC2ZQ8BbfnFRQV
# ESYOszFI2Wv82wnJRfN20VRS3hpLgIR4hjzL0hpoYGk81coWJ+KdPvMvaB0WkE/2
# qHxJ0ucS638ZxqU14lDnki7CcoKCz6eum5A19WZQHkqUJfdkDjHkccpL6uoG8pbF
# 0LJAQQZxst7VvwDDjAmSFTUms+wV/FbWBqi7fTJnjq3hj0XbQcd8hjj/q8d6ylgx
# CZSKi17yVp2NL+cnT6Toy+rN+nM8M7LnLqCrO2JP3oW//1sfuZDKiDEb1AQ8es9X
# r/u6bDTnYCTKIsDq1BtmXUqEG1NqzJKS4kOmxkYp2WyODi7vQTCBZtVFJfVZ3j7O
# gWmnhFr4yUozZtqgPrHRVHhGNKlYzyjlroPxul+bgIspzOwbtmsgY1MCAwEAAaOC
# AV0wggFZMBIGA1UdEwEB/wQIMAYBAf8CAQAwHQYDVR0OBBYEFO9vU0rp5AZ8esri
# kFb2L9RJ7MtOMB8GA1UdIwQYMBaAFOzX44LScV1kTN8uZz/nupiuHA9PMA4GA1Ud
# DwEB/wQEAwIBhjATBgNVHSUEDDAKBggrBgEFBQcDCDB3BggrBgEFBQcBAQRrMGkw
# JAYIKwYBBQUHMAGGGGh0dHA6Ly9vY3NwLmRpZ2ljZXJ0LmNvbTBBBggrBgEFBQcw
# AoY1aHR0cDovL2NhY2VydHMuZGlnaWNlcnQuY29tL0RpZ2lDZXJ0VHJ1c3RlZFJv
# b3RHNC5jcnQwQwYDVR0fBDwwOjA4oDagNIYyaHR0cDovL2NybDMuZGlnaWNlcnQu
# Y29tL0RpZ2lDZXJ0VHJ1c3RlZFJvb3RHNC5jcmwwIAYDVR0gBBkwFzAIBgZngQwB
# BAIwCwYJYIZIAYb9bAcBMA0GCSqGSIb3DQEBCwUAA4ICAQAXzvsWgBz+Bz0RdnEw
# vb4LyLU0pn/N0IfFiBowf0/Dm1wGc/Do7oVMY2mhXZXjDNJQa8j00DNqhCT3t+s8
# G0iP5kvN2n7Jd2E4/iEIUBO41P5F448rSYJ59Ib61eoalhnd6ywFLerycvZTAz40
# y8S4F3/a+Z1jEMK/DMm/axFSgoR8n6c3nuZB9BfBwAQYK9FHaoq2e26MHvVY9gCD
# A/JYsq7pGdogP8HRtrYfctSLANEBfHU16r3J05qX3kId+ZOczgj5kjatVB+NdADV
# ZKON/gnZruMvNYY2o1f4MXRJDMdTSlOLh0HCn2cQLwQCqjFbqrXuvTPSegOOzr4E
# Wj7PtspIHBldNE2K9i697cvaiIo2p61Ed2p8xMJb82Yosn0z4y25xUbI7GIN/TpV
# fHIqQ6Ku/qjTY6hc3hsXMrS+U0yy+GWqAXam4ToWd2UQ1KYT70kZjE4YtL8Pbzg0
# c1ugMZyZZd/BdHLiRu7hAWE6bTEm4XYRkA6Tl4KSFLFk43esaUeqGkH/wyW4N7Oi
# gizwJWeukcyIPbAvjSabnf7+Pu0VrFgoiovRDiyx3zEdmcif/sYQsfch28bZeUz2
# rtY/9TCA6TD8dC3JE3rYkrhLULy7Dc90G6e8BlqmyIjlgp2+VqsS9/wQD7yFylIz
# 0scmbKvFoW2jNrbM1pD2T7m3XDCCBu0wggTVoAMCAQICEAhP3DNPfkVO28MPj/mS
# GDUwDQYJKoZIhvcNAQELBQAwaTELMAkGA1UEBhMCVVMxFzAVBgNVBAoTDkRpZ2lD
# ZXJ0LCBJbmMuMUEwPwYDVQQDEzhEaWdpQ2VydCBUcnVzdGVkIEc0IFRpbWVTdGFt
# cGluZyBSU0E0MDk2IFNIQTI1NiAyMDI1IENBMTAeFw0yNjA4MDUwMDAwMDBaFw0z
# NzExMDQyMzU5NTlaMGMxCzAJBgNVBAYTAlVTMRcwFQYDVQQKEw5EaWdpQ2VydCwg
# SW5jLjE7MDkGA1UEAxMyRGlnaUNlcnQgU0hBMjU2IFJTQTQwOTYgVGltZXN0YW1w
# IFJlc3BvbmRlciAyMDI2IDEwggIiMA0GCSqGSIb3DQEBAQUAA4ICDwAwggIKAoIC
# AQC2e6byyf7NSvjUm0xls/04xjD4fAkOkbnGQi7+Wpx81iYxfzViaxSIctuH3KSl
# 5YEYpMuFgGsA31N2D9ATMbfZdw5uaAhuWevQKhDdZIB4NnqcfpfpWQXJiQnDdAEl
# ETC+bhSEvNLGbA8DtwUpFMQ4yyYQSPqomT92osQAv6hBi47ATZS6JfVWe6XxhF4j
# JZ3iSAuf2Cros1czRSmWRHqMv9AfGZvp8ygYElhudpQjtcPpwoOl6QrZJUyV3iIN
# vN4cO05prGV0fkjG426xDr2d3z9lcSIHkdvGPdGUrXdxfVbgOUVcp2/8ISEzwKPW
# ++Wa+E2ujI91EZtukGWDJ/xZ27k3oHKEXBRGfRTqjOU+jE3ba/5++JSE/7oNHnjs
# 5mekExYN96LV/mxUbCKJb8pBNY4r3uD7hEmk/M81XhVgwDA7aMzYC3LZBg9WY5BM
# mbSay5ecmtJuXaB/0nKWmQmVZeqTVDgsmzHP5MQuhAJkiWNuC9MmCg9TZHXbJ2/y
# LVSov9p16UDTLtT0+aa1vN71fHeu1qMLlLNB3WOB/ADCxr3S/1hxI92Z6jKgEED/
# btwIvbfuXkNNhg8MtDg43c4tMZae9FvqMOt/9PvmAxF9TNIsIFB8G6yb36ZJZGUL
# 8N/pL971DyLXcK6HM5PYnH5X+eVtczhCgHCVQCF6XDAlPQIDAQABo4IBlTCCAZEw
# DAYDVR0TAQH/BAIwADAdBgNVHQ4EFgQUFMljijAu1Er7bpTz5uNAfvXszeIwHwYD
# VR0jBBgwFoAU729TSunkBnx6yuKQVvYv1Ensy04wDgYDVR0PAQH/BAQDAgeAMBYG
# A1UdJQEB/wQMMAoGCCsGAQUFBwMIMIGVBggrBgEFBQcBAQSBiDCBhTAkBggrBgEF
# BQcwAYYYaHR0cDovL29jc3AuZGlnaWNlcnQuY29tMF0GCCsGAQUFBzAChlFodHRw
# Oi8vY2FjZXJ0cy5kaWdpY2VydC5jb20vRGlnaUNlcnRUcnVzdGVkRzRUaW1lU3Rh
# bXBpbmdSU0E0MDk2U0hBMjU2MjAyNUNBMS5jcnQwXwYDVR0fBFgwVjBUoFKgUIZO
# aHR0cDovL2NybDMuZGlnaWNlcnQuY29tL0RpZ2lDZXJ0VHJ1c3RlZEc0VGltZVN0
# YW1waW5nUlNBNDA5NlNIQTI1NjIwMjVDQTEuY3JsMCAGA1UdIAQZMBcwCAYGZ4EM
# AQQCMAsGCWCGSAGG/WwHATANBgkqhkiG9w0BAQsFAAOCAgEAjcU6YR6dUgrfmawJ
# gH59KECxa9Ji8sEi2g10CBDaMiqsaxWyW5cwlT/6ZF5sFznazqVsoC85U9dqLOYq
# Qwst+UQQoNlDHgKRLa3xoc+OReFreFhnTXSG0Vrd2E2CZqUfm+5a+He1MJ/h+tNL
# uA+0Zzhn/Fo+FDYAHWZHx4R79ZsfRFYe9UiXpXBDf6DkUo183Y38NYmR/XfDYf7Y
# Z+oR9t3flbDwK+hgGMs0gNNp1w9Z2CyOyI5or/sSwomAuNQ0hWC9xoU4stD8aWsD
# 7RkcmgVRs6vlIk3zPKQ+ylcheWkMlj+CoVRlFE55pv0ZWCaFt04lwP/rdGHE9qEV
# QZtyRE42ox7oNgC/r+Y4bSlZ3dw9K2x1xLtu6PkPKeLBFjzKigwfqm3Hm+k/+lnM
# E8F5kPZTgiy2HLEHklpryqs6QHnPXrRNeIzkAMyylnRN8P0wmirS0WkU+ywpEWFZ
# 4QNg+9xS43tTuW9x0eXh7NDc1P/sV+zWxHXKH8tFt1ncHdVzqrZaYPyYMLSn2TOX
# ajveJW1L3joiQSPsWRGxkbDDW15jERFE4LvjnGu2O9zD1nLJSMdlYZEikl4w2w+q
# 4IN/R+TIe0H4ngCI1moJCTbevGH4punIxM1Uoi0nmX3ZK+XbRT01uowE5ViXWHng
# 0RgsmrX/EdYUo80r3TfMlkD0/YMxggUOMIIFCgIBATAyMB4xHDAaBgNVBAMME015
# UG93ZXJTaGVsbFNpZ25pbmcCECWLCoS7bFe8TJ0QGboM/rowDQYJYIZIAWUDBAIB
# BQCggYQwGAYKKwYBBAGCNwIBDDEKMAigAoAAoQKAADAZBgkqhkiG9w0BCQMxDAYK
# KwYBBAGCNwIBBDAcBgorBgEEAYI3AgELMQ4wDAYKKwYBBAGCNwIBFTAvBgkqhkiG
# 9w0BCQQxIgQgMH129r8JfzSuNLynDt/qk5bKHIcscexskH4z0AIevgYwDQYJKoZI
# hvcNAQEBBQAEggEArGL+I+fEDKhTWgRv28pm3mVn2Rt9F2qutX7vbRg5qbpdvhp1
# N+Dla+P0Mq2fNtWersoB96XE5tq0m0wjvRgCxeHplmpA/LoscLa2nMVpUQ3GkXOJ
# 6ELCxpQKdUPVKEGex4GBCa7A8KaQTCuomND24R2Ben6mFssi3/JTSH9deKe9QKMM
# KiyTpFExZsepLL5VO3Q6ic/bK4FFxS7fxfvyUPBqUtJFaElYpycJPJ79jWL0pHjG
# vfrHeQufqAXTE56vGgOPF9yzv32v1Q5/Nfgg332lQZGUhomSu51Jd2Y03Cbmf8k1
# TfqphNx7A2RPmaLCse56RpUw/bxF9f6upvMwRaGCAyYwggMiBgkqhkiG9w0BCQYx
# ggMTMIIDDwIBATB9MGkxCzAJBgNVBAYTAlVTMRcwFQYDVQQKEw5EaWdpQ2VydCwg
# SW5jLjFBMD8GA1UEAxM4RGlnaUNlcnQgVHJ1c3RlZCBHNCBUaW1lU3RhbXBpbmcg
# UlNBNDA5NiBTSEEyNTYgMjAyNSBDQTECEAhP3DNPfkVO28MPj/mSGDUwDQYJYIZI
# AWUDBAIBBQCgaTAYBgkqhkiG9w0BCQMxCwYJKoZIhvcNAQcBMBwGCSqGSIb3DQEJ
# BTEPFw0yNjEyMDgxMzMzNDRaMC8GCSqGSIb3DQEJBDEiBCAeGtqY+/oi6XtkCO/n
# ON5zY8pGscJ26D/PAM0x+N7FKDANBgkqhkiG9w0BAQEFAASCAgAxeAKB+zOXD/n8
# 2eb6sXfguQJnWdjEhFNj1DmpVzwMcOk0c/lOJh9arT4/+BsSlFCzF4l7Bff+9Fdc
# svF+hU19d+TPx3olldZLRc9dIKuI2BepWInB8E3Y1GjTwe3hjJvmBh7VslKr4lMb
# uWIPHcIOHsqm+aB1gHy7dr3YX6484kUJiQeJD2P05Xic3gzjGZyU7FuS8cN3dsq/
# 9OwT8UxF4s4qxVdSsT/AOxpqVayhuF0e4xJLiukOb/XZHgZWjI4QI6Dg8h5qNI1O
# 3C9Nl+81DBuIEb8lJTBsFSZyW2evEcbb9t+hzdIXX4dTcZ3N63GpLzRAy4Rjj3Jf
# a90NdsCI97YJmeoNAh446ONBSHTFmt/zv+53Dtq6tLCQnQ9DwXxg1vH/CsWboEaq
# tOmyklsqdXKD14DmFjAI8jaXSrWwNBrTla4ZwRX4XXOGWpxCe2Of3NjNcpNYvHCs
# UtmZmYiv3+C5yYoT1Exbw2oPwp6yrSAO8o1XRT8eqLpoWEsYBYyQ5gujEogXv3iv
# DtCL3AFqlFXH55+JJwwBjn/tYXWFf3uwCPPR5YzBtl2s+Hw9mIPgt7+DHtQ9q44x
# qaQUynnGBEKb+/sNQJhxqqMblUIlDzQCOVQiwp3Qzf+IhQusgCVzLa5QhMZL2qKV
# IgTqbvAycbD8nQACb24yf8MH594nLw==
# SIG # End signature block
