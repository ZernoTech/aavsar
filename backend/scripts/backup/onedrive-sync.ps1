# Read the Cloud Files status of the exact archive. A matching local hash alone
# cannot detect a paused client, a full cloud account or a stalled upload.
function Test-OneDriveInSync([string]$path) {
    if (!('Zerno.CloudFiles' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;

namespace Zerno {
    public static class CloudFiles {
        // Opaque WIN32_FIND_DATAW buffer passed directly to the Cloud Files API.
        [StructLayout(LayoutKind.Sequential, Size = 592)]
        private struct FindData { private uint attributes; }

        [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindFirstFile(string path, out FindData data);
        [DllImport("kernel32.dll")]
        private static extern bool FindClose(IntPtr handle);
        [DllImport("cldapi.dll", ExactSpelling = true)]
        private static extern uint CfGetPlaceholderStateFromFindData(ref FindData data);

        public static bool InSync(string path) {
            FindData data;
            IntPtr handle = FindFirstFile(path, out data);
            if (handle == new IntPtr(-1)) return false;
            try {
                const uint inSync = 0x08;
                uint state = CfGetPlaceholderStateFromFindData(ref data);
                return state != UInt32.MaxValue && (state & inSync) != 0;
            } finally { FindClose(handle); }
        }
    }
}
'@
    }
    return [Zerno.CloudFiles]::InSync($path)
}

function Wait-OneDriveSync([string]$path, [int]$timeoutSeconds = 300) {
    $timer = [Diagnostics.Stopwatch]::StartNew()
    Write-Host 'Waiting up to five minutes for Windows to confirm OneDrive sync...'
    while (!(Test-OneDriveInSync $path)) {
        if ($timer.Elapsed.TotalSeconds -ge $timeoutSeconds) {
            throw 'OneDrive sync unconfirmed. Check the OneDrive client, available storage and uploaded file online.'
        }
        Start-Sleep -Seconds 5
    }
    Write-Host 'Windows reports the encrypted archive is in sync with OneDrive.'
}
