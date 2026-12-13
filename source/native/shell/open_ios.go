package shell

/*
#include <stdlib.h>
void startLogin(const char *url);
*/
import "C"

import "unsafe"

func openBrowser(raw string) error {
	url := C.CString(raw)
	defer C.free(unsafe.Pointer(url))
	C.startLogin(url)
	return nil
}

//export finishLogin
func finishLogin(raw *C.char) {
	callback := C.GoString(raw)
	go handleLogin(callback)
}
