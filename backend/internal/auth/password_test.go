package auth

import (
	"testing"
	"time"
)

func TestHashVerifyRoundTrip(t *testing.T) {
	encoded, err := Hash("correct horse battery staple")
	if err != nil {
		t.Fatalf("Hash: %v", err)
	}

	ok, err := Verify("correct horse battery staple", encoded)
	if err != nil {
		t.Fatalf("Verify: %v", err)
	}
	if !ok {
		t.Fatal("expected the correct password to verify")
	}

	ok, err = Verify("wrong password", encoded)
	if err != nil {
		t.Fatalf("Verify (wrong): %v", err)
	}
	if ok {
		t.Fatal("expected a wrong password to fail verification")
	}
}

func TestHashIsSaltedAndPHCFormatted(t *testing.T) {
	a, err := Hash("same")
	if err != nil {
		t.Fatal(err)
	}
	b, err := Hash("same")
	if err != nil {
		t.Fatal(err)
	}
	if a == b {
		t.Fatal("expected different salts to produce different hashes")
	}
	if len(a) < 8 || a[:9] != "$argon2id" {
		t.Fatalf("expected argon2id PHC prefix, got %q", a)
	}
}

// A hash is made again once the parameters have moved on, or when it isn't one.
func TestNeedsRehash(t *testing.T) {
	now, err := Hash("same")
	if err != nil {
		t.Fatal(err)
	}
	for encoded, want := range map[string]bool{
		now: false,
		"$argon2id$v=19$m=65536,t=1,p=4$c2FsdHNhbHRzYWx0c2FsdA$aGFzaA": true,
		"": true,
	} {
		if got := NeedsRehash(encoded); got != want {
			t.Errorf("NeedsRehash(%q) = %v, want %v", encoded, got, want)
		}
	}
}

func TestVerifyRejectsMalformedHash(t *testing.T) {
	for _, bad := range []string{"", "plaintext", "$argon2id$bad", "$bcrypt$v=19$..."} {
		if ok, err := Verify("x", bad); ok || err == nil {
			t.Fatalf("expected malformed hash %q to error, got ok=%v err=%v", bad, ok, err)
		}
	}
}

// TestDerivationsWaitTheirTurn: while every place is taken, hashing a password waits, so
// a burst of sign-ins holds no more memory than the places allow.
func TestDerivationsWaitTheirTurn(t *testing.T) {
	for range cap(derivations) {
		derivations <- struct{}{}
	}
	done := make(chan error, 1)
	go func() {
		_, err := Hash("waiting")
		done <- err
	}()
	select {
	case err := <-done:
		t.Fatalf("hashed with every place taken (%v)", err)
	case <-time.After(50 * time.Millisecond):
	}
	<-derivations
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	for range cap(derivations) - 1 {
		<-derivations
	}
}
