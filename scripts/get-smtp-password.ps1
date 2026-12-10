param(
    [string] $Target = "CaterX:GmailSMTP"
)

Add-Type @"
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class CaterxCredentialReader {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct FILETIME {
        public uint dwLowDateTime;
        public uint dwHighDateTime;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL {
        public uint Flags;
        public uint Type;
        [MarshalAs(UnmanagedType.LPWStr)] public string TargetName;
        [MarshalAs(UnmanagedType.LPWStr)] public string Comment;
        public FILETIME LastWritten;
        public uint CredentialBlobSize;
        public IntPtr CredentialBlob;
        public uint Persist;
        public uint AttributeCount;
        public IntPtr Attributes;
        [MarshalAs(UnmanagedType.LPWStr)] public string TargetAlias;
        [MarshalAs(UnmanagedType.LPWStr)] public string UserName;
    }

    [DllImport("Advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    public static extern bool CredRead(string target, uint type, uint reserved, out IntPtr credential);

    [DllImport("Advapi32.dll", EntryPoint = "CredFree", SetLastError = true)]
    public static extern void CredFree(IntPtr credential);
}
"@

$ptr = [IntPtr]::Zero
$read = [CaterxCredentialReader]::CredRead($Target, 2, 0, [ref]$ptr)
if (-not $read) {
    throw "Windows Credential Manager entry '$Target' was not found."
}

try {
    $credential = [Runtime.InteropServices.Marshal]::PtrToStructure($ptr, [type][CaterxCredentialReader+CREDENTIAL])
    $bytes = New-Object byte[] $credential.CredentialBlobSize
    [Runtime.InteropServices.Marshal]::Copy($credential.CredentialBlob, $bytes, 0, [int]$credential.CredentialBlobSize)
    $utf16 = [Text.Encoding]::Unicode.GetString($bytes).TrimEnd([char]0)
    $utf8 = [Text.Encoding]::UTF8.GetString($bytes).TrimEnd([char]0)
    $password = if ($utf16.IndexOf([char]0xFFFD) -ge 0) { $utf8 } else { $utf16 }
    [Console]::Out.Write($password)
} finally {
    [CaterxCredentialReader]::CredFree($ptr)
}
