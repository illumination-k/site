{
  description = "Companion flake for the 'mise cargo backend speedup via aqua + cargo-binstall' post";

  inputs = {
    # Pinned to a specific commit on nixos-26.11 as of 2026-12-31 (mise 2026.10.17).
    nixpkgs.url = "github:NixOS/nixpkgs/02a9f7a576edafdffba565cbfd9fabf5996e88f6";
  };

  outputs = { self, nixpkgs }:
    let
      forAllSystems = f:
        nixpkgs.lib.genAttrs [
          "x86_64-linux"
          "aarch64-linux"
          "x86_64-darwin"
          "aarch64-darwin"
        ] (system: f (import nixpkgs { inherit system; }));
    in {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = [
            pkgs.mise
            pkgs.rustc
            pkgs.cargo
            pkgs.bash
            pkgs.bc
            pkgs.coreutils
            pkgs.curl
          ];

          shellHook = ''
            echo "Reproducible shell for the mise + aqua + cargo-binstall benchmark."
            echo "mise:  $(mise --version)"
            echo "cargo: $(cargo --version)"
            echo "Run ./bench.sh to reproduce the numbers in the post."
          '';
        };
      });
    };
}
