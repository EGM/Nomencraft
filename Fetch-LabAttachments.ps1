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
