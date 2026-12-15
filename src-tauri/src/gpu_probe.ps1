$src = @'
using System;
using System.Runtime.InteropServices;
using System.Text;

public static class VantageDxgi {
    [StructLayout(LayoutKind.Sequential)]
    public struct LUID { public uint LowPart; public int HighPart; }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct DXGI_ADAPTER_DESC {
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string Description;
        public uint VendorId;
        public uint DeviceId;
        public uint SubSysId;
        public uint Revision;
        public UIntPtr DedicatedVideoMemory;
        public UIntPtr DedicatedSystemMemory;
        public UIntPtr SharedSystemMemory;
        public LUID AdapterLuid;
    }

    [ComImport, Guid("770aae78-f26f-4dba-a829-253c83d1b387"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDXGIFactory1 {
        [PreserveSig] int SetPrivateData(ref Guid g, uint s, IntPtr d);
        [PreserveSig] int SetPrivateDataInterface(ref Guid g, IntPtr i);
        [PreserveSig] int GetPrivateData(ref Guid g, out uint s, IntPtr d);
        [PreserveSig] int GetParent(ref Guid g, out IntPtr p);
        [PreserveSig] int EnumAdapters(uint i, out IntPtr a);
        [PreserveSig] int MakeWindowAssociation(IntPtr h, uint f);
        [PreserveSig] int GetWindowAssociation(out IntPtr h);
        [PreserveSig] int CreateSwapChain(IntPtr d, IntPtr s, out IntPtr sc);
        [PreserveSig] int CreateSoftwareAdapter(IntPtr m, out IntPtr a);
        [PreserveSig] int EnumAdapters1(uint i, out IntPtr a);
        [PreserveSig] int IsCurrent();
    }

    [ComImport, Guid("2411e7e1-12ac-4ccf-bd14-9798e8534dc0"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDXGIAdapter {
        [PreserveSig] int SetPrivateData(ref Guid g, uint s, IntPtr d);
        [PreserveSig] int SetPrivateDataInterface(ref Guid g, IntPtr i);
        [PreserveSig] int GetPrivateData(ref Guid g, out uint s, IntPtr d);
        [PreserveSig] int GetParent(ref Guid g, out IntPtr p);
        [PreserveSig] int EnumOutputs(uint i, out IntPtr o);
        [PreserveSig] int GetDesc(out DXGI_ADAPTER_DESC d);
        [PreserveSig] int CheckInterfaceSupport(ref Guid g, out long u);
    }

    [DllImport("dxgi.dll")]
    static extern int CreateDXGIFactory1(ref Guid riid, out IDXGIFactory1 factory);

    public static string Run() {
        Guid iid = new Guid("770aae78-f26f-4dba-a829-253c83d1b387");
        IDXGIFactory1 factory;
        if (CreateDXGIFactory1(ref iid, out factory) != 0) return "";
        Guid aiid = new Guid("2411e7e1-12ac-4ccf-bd14-9798e8534dc0");
        StringBuilder sb = new StringBuilder();
        for (uint i = 0; ; i++) {
            IntPtr p;
            if (factory.EnumAdapters1(i, out p) != 0) break;
            IntPtr q;
            if (Marshal.QueryInterface(p, ref aiid, out q) != 0) continue;
            IDXGIAdapter adapter = (IDXGIAdapter)Marshal.GetObjectForIUnknown(q);
            DXGI_ADAPTER_DESC desc;
            adapter.GetDesc(out desc);
            string luid = "luid_0x" + desc.AdapterLuid.HighPart.ToString("X8") + "_0x" + desc.AdapterLuid.LowPart.ToString("X8") + "_phys_0";
            sb.AppendLine(desc.Description + "|" + luid);
            Marshal.Release(q);
        }
        return sb.ToString();
    }
}
'@

$luid = @{}
try {
    Add-Type -TypeDefinition $src -ErrorAction Stop
    foreach ($row in ([VantageDxgi]::Run() -split "`r?`n")) {
        if (-not $row) { continue }
        $parts = $row -split '\|', 2
        if ($parts.Count -eq 2) { $luid[$parts[0]] = $parts[1] }
    }
} catch { }

$key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
$size = @{}
Get-ChildItem $key | ForEach-Object { $p = Get-ItemProperty $_.PSPath; if ($p.DriverDesc) { $size[$p.DriverDesc] = [int64]$p.'HardwareInformation.qwMemorySize' } }
Get-CimInstance Win32_VideoController | Where-Object { $_.Name -notmatch 'Basic|Remote' } | ForEach-Object { "$([int64]$size[$_.Name]);$([int64]$_.AdapterRAM);$($luid[$_.Name]);$($_.Name)" }
