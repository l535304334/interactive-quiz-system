package local.tiku.internal;
import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;

public class SignatureTest {
    public static void main(String[] args) throws Exception {
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = generator.generateKeyPair();
        byte[] message = "Tiku synthetic signature test".getBytes(StandardCharsets.UTF_8);
        Signature signer = Signature.getInstance("SHA256withECDSA");
        Signature verifier = Signature.getInstance("SHA256withECDSAinP1363Format");
        for (int i = 0; i < 128; i++) {
            signer.initSign(pair.getPrivate());
            signer.update(message);
            byte[] raw = TikuActivity.fixedSignature(signer.sign());
            if (raw.length != 64) throw new AssertionError("Invalid fixed-width signature");
            verifier.initVerify(pair.getPublic());
            verifier.update(message);
            if (!verifier.verify(raw)) throw new AssertionError("Signature conversion broke the proof");
        }
        try {
            TikuActivity.fixedSignature(new byte[]{0x30,0,2,0,2,0,0,0});
            throw new AssertionError("Malformed DER accepted");
        } catch (IllegalArgumentException expected) { }
        String binding = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
        String license = "android-license-00000000-0000-4000-a000-000000000000";
        if (!TikuActivity.validProofBinding(true,"REQUEST",binding) ||
                !TikuActivity.validProofBinding(true,"ACTIVATE",license) ||
                TikuActivity.validProofBinding(true,"ACTIVATE","android-local-test") ||
                TikuActivity.validProofBinding(true,"REQUEST",license) ||
                TikuActivity.validProofBinding(false,"REQUEST",binding) ||
                TikuActivity.validProofBinding(false,"ACTIVATE",license) ||
                TikuActivity.validProofBinding(false,"ACTIVATE","android-local-test"))
            throw new AssertionError("Proof purposes or the removed legacy identity lane were accepted");
        if (!TikuActivity.validExportName(true,"activation-request-00000000-0000-4000-a000-000000000000.json") ||
                TikuActivity.validExportName(false,"activation-request-00000000-0000-4000-a000-000000000000.json") ||
                TikuActivity.validExportName(true,"../activation-request-00000000-0000-4000-a000-000000000000.json") ||
                !TikuActivity.validExportName(false,"learning-backup-00000000-0000-4000-a000-000000000000.json"))
            throw new AssertionError("Export capabilities were mixed");
        if (!TikuActivity.supportsCapacityBackup("local.tiku.internal",true) ||
                TikuActivity.supportsCapacityBackup("local.tiku.internal",false) ||
                TikuActivity.supportsCapacityBackup("local.tiku.internal.licensecandidate",true) ||
                !TikuActivity.supportsCapacityBackup("local.tiku.internal.capacitycandidate",false) ||
                TikuActivity.supportsCapacityBackup("other.package",true))
            throw new AssertionError("Capacity capability was enabled in an unrelated variant");
        System.out.println("128 real P-256 signatures retained validity; malformed DER rejected");
    }
}
