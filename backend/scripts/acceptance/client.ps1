# Dot-source in a dedicated Windows PowerShell 5.1 session. Responses stay in
# process memory. Only selected status and financial fields are displayed.
Add-Type -AssemblyName System.Net.Http
$script:AcceptanceClients = @{}
$script:AcceptanceResponses = @{}
$script:AcceptanceRevisions = @{}
$script:AcceptanceBase = 'http://127.0.0.1:5001/api/v1'

function New-AcceptanceClient {
    param([Parameter(Mandatory)][ValidateSet('Admin','Staff','StudentA','StudentB','DraftA','DraftB','Anonymous')][string]$Identity)
    if ($script:AcceptanceClients.ContainsKey($Identity)) { throw 'Client already exists; preserve its cookie jar' }
    $handler = New-Object System.Net.Http.HttpClientHandler
    $handler.CookieContainer = New-Object System.Net.CookieContainer
    $handler.UseCookies = $true
    $handler.AllowAutoRedirect = $false
    $handler.UseProxy = $false
    $client = New-Object System.Net.Http.HttpClient -ArgumentList $handler
    $client.Timeout = [TimeSpan]::FromSeconds(30)
    $client.DefaultRequestHeaders.Add('Origin','http://127.0.0.1:5174')
    $script:AcceptanceClients[$Identity] = $client
}

function Invoke-AcceptanceRequest {
    param([Parameter(Mandatory)][string]$Identity, [Parameter(Mandatory)][ValidateSet('GET','POST','PUT','PATCH')][string]$Method, [Parameter(Mandatory)][string]$Path, [hashtable]$Body, [string]$ReceiptFile, [guid]$OperationId, [ValidateSet('PAYMENT','CORRECTION')][string]$Purpose, [Parameter(Mandatory)][int]$ExpectedStatus)
    if (!$script:AcceptanceClients.ContainsKey($Identity)) { throw 'Create the named acceptance client first' }
    if ($Path -notmatch '^/[A-Za-z0-9/?=&_.%-]+$' -or $Path.StartsWith('//') -or $Path.Contains('..') -or $Path.Contains('%')) { throw 'Invalid acceptance API path' }
    if ($ReceiptFile -and ($Body -or $OperationId -eq [guid]::Empty -or !$Purpose)) { throw 'Multipart requires a receipt, operation UUID and purpose' }
    $request = New-Object System.Net.Http.HttpRequestMessage -ArgumentList @((New-Object System.Net.Http.HttpMethod -ArgumentList $Method),($script:AcceptanceBase + $Path))
    $response = $null
    try {
        if ($ReceiptFile) {
            $multipart = New-Object System.Net.Http.MultipartFormDataContent
            $request.Content = $multipart
            $multipart.Add((New-Object System.Net.Http.StringContent -ArgumentList $OperationId.ToString()),'operationId')
            $multipart.Add((New-Object System.Net.Http.StringContent -ArgumentList $Purpose),'purpose')
            $stream = [IO.File]::OpenRead((Resolve-Path -LiteralPath $ReceiptFile).Path)
            $fileContent = New-Object System.Net.Http.StreamContent -ArgumentList $stream
            $fileContent.Headers.ContentType = New-Object System.Net.Http.Headers.MediaTypeHeaderValue -ArgumentList 'application/octet-stream'
            $multipart.Add($fileContent,'receipt','synthetic-receipt')
        } elseif ($null -ne $Body) {
            $request.Content = New-Object System.Net.Http.StringContent -ArgumentList @(($Body | ConvertTo-Json -Depth 20 -Compress),[Text.Encoding]::UTF8,'application/json')
        }
        $response = $script:AcceptanceClients[$Identity].SendAsync($request).GetAwaiter().GetResult()
        $status = [int]$response.StatusCode
        $parsed = $null
        if ($status -ne 303) {
            $raw = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
            try { $parsed = $raw | ConvertFrom-Json -ErrorAction Stop } catch { }
        }
        $script:AcceptanceResponses[$Identity] = $parsed
        $data = $parsed.data
        if ($data -and $data.id) {
            if ($null -ne $data.revision) { $script:AcceptanceRevisions["$Identity/$($data.id)/revision"] = $data.revision }
            if ($null -ne $data.version) { $script:AcceptanceRevisions["$Identity/$($data.id)/version"] = $data.version }
        }
        $summary = [ordered]@{ Identity=$Identity; HTTP=$status; Expected=$ExpectedStatus; Result= $(if ($status -eq $ExpectedStatus) {'PASS'} else {'FAIL'}) }
        if ($parsed.errorCode -match '^[A-Z_]+$') { $summary.ErrorCode = $parsed.errorCode }
        foreach ($field in @('verificationStatus','status','revision','version','totalMinor','minimumAdvanceMinor','paidMinor','remainingMinor','classEligible','drivingTestEligible','activated','loginRequired','mobileVerified','financialStateKnown')) {
            if ($data -and $data.PSObject.Properties[$field]) { $summary[$field] = $data.$field }
        }
        [pscustomobject]$summary
        if ($status -ne $ExpectedStatus) { throw "Unexpected HTTP status $status (expected $ExpectedStatus)" }
    } finally {
        if ($response) { $response.Dispose() }
        $request.Dispose()
    }
}

function Connect-AcceptanceIdentity {
    param([Parameter(Mandatory)][ValidateSet('Admin','Staff','StudentA','StudentB')][string]$Identity, [Parameter(Mandatory)][string]$Identifier, [Parameter(Mandatory)][Security.SecureString]$Password)
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($Password)
    try {
        $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
        $body = @{password=$plain}
        if ($Identifier.Contains('@')) { $body.email=$Identifier } else { $body.phone=$Identifier }
        Invoke-AcceptanceRequest -Identity $Identity -Method POST -Path '/auth/login' -Body $body -ExpectedStatus 200
    } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer); $plain=$null; $body=$null }
}

function Close-AcceptanceClients {
    foreach ($client in $script:AcceptanceClients.Values) { $client.Dispose() }
    $script:AcceptanceClients.Clear(); $script:AcceptanceResponses.Clear(); $script:AcceptanceRevisions.Clear()
}
