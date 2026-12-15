param([Parameter(Mandatory=$true)][string]$CsvPath)
$rows = Import-Csv -LiteralPath $CsvPath -Header A,B
$ids = @($rows | Where-Object { $_.B -cmatch '^rzp_test_[A-Za-z0-9]{10,32}$' })
$secrets = @($rows | Where-Object { $_.A -match 'secret' })
if ($ids.Count -ne 1 -or $secrets.Count -ne 1 -or !$secrets[0].B) { throw 'Expected one test credential pair.' }
$env:KOSH_TEST_KEY_ID=$ids[0].B
$env:KOSH_TEST_SECRET=$secrets[0].B
try {
  Start-Process -FilePath (Get-Command node.exe).Source -ArgumentList 'preview/server.cjs' -WindowStyle Hidden -WorkingDirectory (Split-Path $PSScriptRoot -Parent)
} finally {
  Remove-Item Env:KOSH_TEST_SECRET,Env:KOSH_TEST_KEY_ID
}
