# sshlib loads its ciphers, MACs and key exchanges by class name (BlockCipherFactory's Class.forName and the like), so
# R8 must keep them under their own names (Tink's Ed25519 / X25519 are referenced directly and kept anyway). Without
# these rules a release build probes host keys fine but every real sign-in fails while switching on encryption.
-keep class com.trilead.ssh2.** { *; }
-keep class org.connectbot.** { *; }
-keep class asia.hombre.** { *; }
