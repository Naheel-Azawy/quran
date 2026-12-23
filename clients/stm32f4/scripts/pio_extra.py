# PlatformIO hook: generate the data, pass the machine flags to the linker and
# add the `upload_text` target.
Import("env")  # noqa: F821  (provided by SCons)

import os
import sys

project = env.subst("$PROJECT_DIR")
sys.path.insert(0, os.path.join(project, "scripts"))
import gen  # noqa: E402

gen.generate()

env.Append(LINKFLAGS=["-mfloat-abi=soft", "--specs=nano.specs", "--specs=nosys.specs",
                      "-nostartfiles", "-Wl,-u,_sbrk"])


def upload_text(source, target, env):
    env.AutodetectUploadPort()
    tool = os.path.join(project, "tools", "upload_text.py")
    text = os.path.abspath(os.path.join(project, "..", "..", "build", "text.bin"))
    return env.Execute(
        f'"$PYTHONEXE" "{tool}" --port "{env.subst("$UPLOAD_PORT")}" "{text}"')


env.AddCustomTarget(
    name="upload_text",
    dependencies=None,
    actions=[upload_text],
    title="Upload text",
    description="Write build/text.bin to the SPI flash through the running firmware")
