# Dot-source in a dedicated PowerShell 5.1 window from backend. No commands run
# migrations or initialize persistence until the operator calls a function.
$script:AcceptanceUri = 'mongodb://127.0.0.1:27017/driveflow_acceptance?replicaSet=rs0&directConnection=true'

function Set-AcceptanceEnvironment {
    if ((Get-Location).Path -ne 'D:\DriveFlow\backend') { throw 'Run from D:\DriveFlow\backend' }
    if ((Read-Host 'Confirm synthetic-only acceptance environment by typing driveflow_acceptance') -cne 'driveflow_acceptance') { throw 'Authorization declined' }
    $env:NODE_ENV='test'; $env:MONGODB_URI=$script:AcceptanceUri; $env:PORT='5001'; $env:API_PREFIX='/api/v1'; $env:CLIENT_URL='http://127.0.0.1:5174'
    $env:DRIVEFLOW_ACCEPTANCE_HOST='127.0.0.1'; $env:DRIVEFLOW_ACCEPTANCE_AUTHORIZED='yes'
    $env:COURSE_PACKAGES_ENABLED='true'; $env:STUDENT_MOBILE_REGISTRATION_ENABLED='true'; $env:ADMISSION_PAYMENTS_ENABLED='true'; $env:STUDENT_SELF_REGISTRATION_ENABLED='false'
    $env:SMS_PROVIDER='fake'; $env:SMS_DEV_SHOW_OTP='false'; $env:EMAIL_OTP_PROVIDER='fake'; $env:RECEIPT_STORAGE_PROVIDER='fake'
    $env:TURNSTILE_ALLOWED_HOSTNAMES='127.0.0.1'; $env:TURNSTILE_VERIFICATION_TIMEOUT_MS='3000'; $env:STUDENT_MANUAL_ADDRESS_REGIONS='Tamil Nadu'
    $env:JWT_ACCESS_EXPIRES_IN_SECONDS='900'; $env:JWT_REFRESH_EXPIRES_IN_SECONDS='604800'; $env:BCRYPT_SALT_ROUNDS='10'; $env:JWT_ISSUER='driveflow-acceptance-api'; $env:JWT_AUDIENCE='driveflow-acceptance-client'
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
    try {
        foreach ($entry in @(@('JWT_ACCESS_SECRET',64),@('JWT_REFRESH_SECRET',64),@('OTP_HASH_SECRET',32),@('TURNSTILE_SECRET_KEY',32))) {
            $bytes=New-Object byte[] ([int]$entry[1]); $rng.GetBytes($bytes)
            [Environment]::SetEnvironmentVariable($entry[0],([BitConverter]::ToString($bytes)).Replace('-','').ToLowerInvariant(),'Process')
        }
    } finally { $rng.Dispose() }
    $env:ACCEPTANCE_STUDENT_A_PHONE=Read-Host 'Synthetic Student A mobile number (no real delivery)'
    $env:ACCEPTANCE_STUDENT_B_PHONE=Read-Host 'Distinct synthetic Student B mobile number (no real delivery)'
    $env:SUPER_ADMIN_EMAIL='acceptance-admin@example.test'
    foreach ($name in @('SUPER_ADMIN_PASSWORD','ACCEPTANCE_STAFF_PASSWORD')) {
        $secure=Read-Host "Enter distinct synthetic $name (minimum 16 characters)" -AsSecureString
        $ptr=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
        try { [Environment]::SetEnvironmentVariable($name,[Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr),'Process') }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr); $secure.Dispose() }
    }
    Write-Host 'Process-local acceptance configuration prepared'
}

function Assert-AcceptanceTarget {
    if ($env:NODE_ENV -cne 'test' -or $env:MONGODB_URI -cne $script:AcceptanceUri -or $env:DRIVEFLOW_ACCEPTANCE_AUTHORIZED -cne 'yes') { throw 'Unsafe acceptance target' }
    # Windows PowerShell 5.1 strips embedded double quotes in native arguments.
    # Use JavaScript single-quoted literals in all mongosh --eval arguments.
    & mongosh $script:AcceptanceUri --quiet --eval "const h=db.hello(); if(db.getName()!=='driveflow_acceptance' || h.setName!=='rs0' || !h.isWritablePrimary || h.msg==='isdbgrid') quit(1); print('Acceptance target verified')"
    if ($LASTEXITCODE -ne 0) { throw 'Acceptance topology preflight failed' }
    if (Get-NetTCPConnection -LocalPort 5001 -State Listen -ErrorAction SilentlyContinue) { throw 'Stop the acceptance server before preparing persistence' }
}

function Initialize-AcceptanceDatabase {
    Assert-AcceptanceTarget
    if ((Read-Host 'Authorize initialization of the empty acceptance database by typing bootstrap') -cne 'bootstrap') { throw 'Bootstrap authorization declined' }
    try {
        $env:DRIVEFLOW_ACCEPTANCE_BOOTSTRAP='yes'
        & pnpm exec tsx scripts/acceptance/main.ts bootstrap
        if ($LASTEXITCODE -ne 0) { throw 'Acceptance bootstrap failed; preserve partial state for review' }
    } finally {
        Remove-Item Env:DRIVEFLOW_ACCEPTANCE_BOOTSTRAP,Env:SUPER_ADMIN_PASSWORD,Env:ACCEPTANCE_STAFF_PASSWORD -ErrorAction SilentlyContinue
    }
}

function Invoke-AcceptanceMigration {
    param([Parameter(Mandatory)][ValidateSet('students-v1','students-v2','courses-v1','admissions-v1')][string]$Migration)
    Assert-AcceptanceTarget
    $scriptPath="scripts/migrate-$Migration.ts"
    $common=@('--database','driveflow_acceptance','--confirm-database','driveflow_acceptance','--replica-set','rs0')
    & pnpm exec tsx $scriptPath --mode dry-run @common
    if ($LASTEXITCODE -ne 0) { throw 'Dry-run failed' }
    if ((Read-Host 'Review dry-run. Type backup to create and restore an isolated backup for verification') -cne 'backup') { throw 'Backup declined' }
    $stamp=[DateTime]::UtcNow.ToString('yyyyMMddHHmmssfff')
    $restoreDb="driveflow_acceptance_restore_$stamp"
    $backup=Join-Path ([IO.Path]::GetTempPath()) "DriveFlow-Acceptance-$Migration-$stamp.archive"
    $restoreUri=$script:AcceptanceUri.Replace('/driveflow_acceptance?',"/${restoreDb}?")
    # An explicit timestamped restoration database, distinct from all business databases.
    & mongosh $restoreUri --quiet --eval 'if(!/^driveflow_acceptance_restore_[0-9]{17}$/.test(db.getName()) || db.getCollectionNames().length!==0) quit(1)'
    if ($LASTEXITCODE -ne 0) { throw 'Restore target is unsafe or already populated' }
    & mongodump "--uri=$script:AcceptanceUri" "--archive=$backup"
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $backup)) { throw 'Backup failed' }
    $hash=(Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash.ToLowerInvariant()
    & mongorestore '--uri=mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true' "--archive=$backup" '--nsInclude=driveflow_acceptance.*' '--nsFrom=driveflow_acceptance.*' "--nsTo=${restoreDb}.*" --stopOnError
    if ($LASTEXITCODE -ne 0) { throw 'Restore failed; do not apply' }
    # Compare collection contents and index definitions without printing documents.
    $verify="const dest=db.getSiblingDB('$restoreDb'); const a=db.runCommand({dbHash:1}); const b=dest.runCommand({dbHash:1}); if(!a.ok||!b.ok) quit(1); const names=db.getCollectionNames().sort(); if(JSON.stringify(names)!==JSON.stringify(dest.getCollectionNames().sort())) quit(1); for(const n of names){ if(a.collections[n]!==b.collections[n]||db.getCollection(n).countDocuments({})!==dest.getCollection(n).countDocuments({})) quit(1); const indexes=x=>x.getCollection(n).getIndexes().map(i=>{delete i.ns;return i}).sort((l,r)=>l.name.localeCompare(r.name)); if(JSON.stringify(indexes(db))!==JSON.stringify(indexes(dest))) quit(1); } print('Restoration content and indexes verified');"
    & mongosh $script:AcceptanceUri --quiet --eval $verify
    if ($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $backup -Algorithm SHA256).Hash.ToLowerInvariant() -cne $hash) { throw 'Restoration or SHA256 verification failed' }
    if ((Read-Host "Confirm maintenance authorization for $Migration on driveflow_acceptance by typing apply") -cne 'apply') { throw 'Apply declined' }
    Assert-AcceptanceTarget
    & pnpm exec tsx $scriptPath --mode apply @common --maintenance-authorized yes --restore-verified yes --backup-file $backup --backup-sha256 $hash
    if ($LASTEXITCODE -ne 0) { throw 'Migration apply failed; preserve state for review' }
    & pnpm exec tsx $scriptPath --mode verify @common
    if ($LASTEXITCODE -ne 0) { throw 'Migration verification failed' }
    Write-Host "$Migration verified. Preserve the backup and restore database for separately authorized cleanup."
}
