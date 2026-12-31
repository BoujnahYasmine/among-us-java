package starcrew.shared;

import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

public final class NetUtil {
    private NetUtil() {
    }

    /** Adapters that friends can never reach (virtual machines, WSL, Docker...). */
    private static final String[] HIDDEN = {"vmware", "virtualbox", "vmnet", "hyper-v", "vethernet", "wsl", "docker", "loopback"};

    /**
     * This computer's IPv4 addresses that friends can use to join: Wi-Fi / Ethernet first, then virtual-LAN apps
     * (Tailscale, ZeroTier, Radmin VPN). Virtual-machine adapters are left out.
     */
    public static List<String> localAddresses() {
        List<String> main = new ArrayList<>(), vpn = new ArrayList<>();
        try {
            for (NetworkInterface ni : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                if (!ni.isUp() || ni.isLoopback()) continue;
                String name = (ni.getDisplayName() + " " + ni.getName()).toLowerCase();
                boolean hidden = false;
                for (String h : HIDDEN) hidden |= name.contains(h);
                if (hidden) continue;
                boolean isVpn = name.contains("tailscale") || name.contains("zerotier") || name.contains("radmin") || ni.isVirtual();
                for (InetAddress a : Collections.list(ni.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || a.isLoopbackAddress() || a.isLinkLocalAddress()) continue;
                    String ip = a.getHostAddress();
                    String label = name.contains("tailscale") ? ip + " (Tailscale)" : name.contains("zerotier") ? ip + " (ZeroTier)"
                            : name.contains("radmin") ? ip + " (Radmin)" : ip;
                    (isVpn ? vpn : main).add(label);
                }
            }
        } catch (Exception ignored) {
        }
        main.addAll(vpn);
        return main;
    }
}
