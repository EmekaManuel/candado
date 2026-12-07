//! beacon: the program Candado protects in the demo. Any instruction is `ping` and logs the version.
use solana_account_info::AccountInfo;
use solana_msg::msg;
use solana_program_error::ProgramResult;
use solana_pubkey::Pubkey;

#[cfg(not(feature = "v2"))]
pub const VERSION: &str = "beacon v1";
#[cfg(feature = "v2")]
pub const VERSION: &str = "beacon v2";

solana_program_entrypoint::entrypoint!(process_instruction);

pub fn process_instruction(_program_id: &Pubkey, _accounts: &[AccountInfo], _data: &[u8]) -> ProgramResult {
    msg!(VERSION);
    Ok(())
}
