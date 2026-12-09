package local.tiku.internal;

import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;

final class BackupUpload implements AutoCloseable {
    static final int MAX_BYTES = 16 * 1024 * 1024;
    static final int CHUNK_BYTES = 96 * 1024;
    private final Path file;
    private final int length;
    private final byte[] expected;
    private final MessageDigest digest;
    private FileOutputStream received;
    private int bytes;
    private int next;
    private boolean verified;

    BackupUpload(Path cache, int length, String expectedHash) throws IOException, NoSuchAlgorithmException {
        if (length < 1 || length > MAX_BYTES || !expectedHash.matches("[a-f0-9]{64}"))
            throw new IllegalArgumentException("BACKUP_INPUT");
        this.length = length;
        expected = new byte[32];
        for (int index=0; index<expected.length; index++)
            expected[index] = (byte)Integer.parseInt(expectedHash.substring(index*2,index*2+2),16);
        digest = MessageDigest.getInstance("SHA-256");
        file = Files.createTempFile(cache,"tiku-backup-",".part");
        try { received = new FileOutputStream(file.toFile()); }
        catch (IOException error) { Files.deleteIfExists(file); throw error; }
    }

    int append(int index, String base64) throws IOException {
        if (received == null) throw new IllegalStateException("BACKUP_CLOSED");
        int count = Math.min(CHUNK_BYTES,length-bytes);
        if (index != next || count < 1 || base64.length() != ((count+2)/3)*4)
            throw new IllegalArgumentException("BACKUP_CHUNK");
        byte[] part = Base64.getDecoder().decode(base64);
        if (part.length != count) throw new IllegalArgumentException("BACKUP_CHUNK");
        received.write(part);
        digest.update(part);
        bytes += count;
        return ++next;
    }

    void finish() throws IOException {
        if (received == null || bytes != length || !MessageDigest.isEqual(expected,digest.digest()))
            throw new IllegalStateException("BACKUP_INCOMPLETE");
        received.getFD().sync();
        received.close();
        received = null;
        verified = true;
    }

    void copyTo(OutputStream output) throws IOException {
        if (!verified) throw new IllegalStateException("BACKUP_INCOMPLETE");
        try (InputStream input = Files.newInputStream(file)) {
            byte[] buffer = new byte[64*1024];
            for (int got; (got=input.read(buffer))!=-1;) output.write(buffer,0,got);
        }
    }

    @Override public void close() throws IOException {
        verified = false;
        try {
            if (received != null) received.close();
        } finally {
            received = null;
            Files.deleteIfExists(file);
        }
    }
}
