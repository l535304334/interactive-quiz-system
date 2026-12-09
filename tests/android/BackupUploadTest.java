package local.tiku.internal;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Base64;

public final class BackupUploadTest {
    private interface Action {
        void run() throws Exception;
    }

    private static void rejected(Action action) throws Exception {
        try {
            action.run();
        } catch (IllegalArgumentException | IllegalStateException expected) {
            return;
        }
        throw new AssertionError("Invalid stream action succeeded");
    }

    private static String hash(byte[] bytes) throws Exception {
        StringBuilder result = new StringBuilder();
        for (byte value : MessageDigest.getInstance("SHA-256").digest(bytes))
            result.append(String.format("%02x",value & 0xff));
        return result.toString();
    }

    static void push(BackupUpload stream, byte[] bytes) throws IOException {
        for (int offset=0, index=0;offset<bytes.length;offset+=BackupUpload.CHUNK_BYTES,index++) {
            byte[] data=Arrays.copyOfRange(bytes,offset,Math.min(offset+BackupUpload.CHUNK_BYTES,bytes.length));
            stream.append(index,Base64.getEncoder().encodeToString(data));
        }
    }

    public static void main(String[] args) throws Exception {
        final byte[] bytes;
        if (args.length==1) bytes=Files.readAllBytes(Paths.get(args[0]));
        else {
            bytes=new byte[9_020_982];
            new java.util.Random(44).nextBytes(bytes);
        }
        String digest=hash(bytes);
        Path work=Files.createTempDirectory("tiku-backup-upload-test-");
        try {
            rejected(()->new BackupUpload(work,BackupUpload.MAX_BYTES+1,digest));
            byte[] first=Arrays.copyOf(bytes,BackupUpload.CHUNK_BYTES);
            String chunk=Base64.getEncoder().encodeToString(first);
            try (BackupUpload stream=new BackupUpload(work,bytes.length,digest)) {
                rejected(()->stream.append(1,chunk));
                rejected(()->stream.append(0,"%%"));
                rejected(()->stream.append(0,chunk+"AAAA"));
                rejected(()->stream.copyTo(new ByteArrayOutputStream()));
                rejected(stream::finish);
                stream.append(0,chunk);
                rejected(()->stream.append(0,chunk));
            }
            try (BackupUpload stream=new BackupUpload(work,bytes.length,
                    "0000000000000000000000000000000000000000000000000000000000000000")) {
                push(stream,bytes);
                rejected(stream::finish);
                rejected(()->stream.copyTo(new ByteArrayOutputStream()));
            }
            try (BackupUpload stream=new BackupUpload(work,bytes.length,digest)) {
                push(stream,bytes);
                stream.finish();
                rejected(()->stream.append(0,chunk));
                ByteArrayOutputStream output=new ByteArrayOutputStream();
                stream.copyTo(output);
                if(!Arrays.equals(bytes,output.toByteArray()))throw new AssertionError("Bytes changed during staging");
            }
            try(java.util.stream.Stream<Path> staged=Files.list(work)) {
                if(staged.findAny().isPresent())throw new AssertionError("Private temporary backup remains");
            }
            System.out.println("PASS backup stream: "+bytes.length+" bytes, SHA-256 "+digest+", invalid chunks and partial exports rejected");
        } finally {
            Files.delete(work);
        }
    }
}
