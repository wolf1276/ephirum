// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {FHE, ebool, euint8} from "@fhevm/solidity/lib/FHE.sol";

/// @notice Pure encrypted action normalization and bounded movement helper for 0..5 arena coordinates.
/// @dev Leaves all ACL management on returned handles to the caller and never grants ACL on inputs or outputs.
library EncryptedActions {
    uint8 internal constant ACTION_WAIT = 0;
    uint8 internal constant ACTION_NORTH = 1;
    uint8 internal constant ACTION_EAST = 2;
    uint8 internal constant ACTION_SOUTH = 3;
    uint8 internal constant ACTION_WEST = 4;
    uint8 internal constant ACTION_ATTACK = 5;
    uint8 internal constant MAX_VALID_ACTION = ACTION_ATTACK;

    uint8 internal constant MIN_COORD = 0;
    uint8 internal constant MAX_COORD = 5;

    /// @notice Normalizes an encrypted action code: 0..5 stay unchanged, all other codes map to 0 (wait).
    function normalize(euint8 action) internal returns (euint8) {
        ebool isValid = FHE.le(action, MAX_VALID_ACTION);
        return FHE.select(isValid, action, FHE.asEuint8(ACTION_WAIT));
    }

    /// @notice Computes the next encrypted (x, y) position on a 0..5 grid for a single action.
    /// @dev Action mapping: 0=wait, 1=north (y-1), 2=east (x+1), 3=south (y+1), 4=west (x-1), 5=attack (stays).
    ///      Invalid action codes normalize to wait (0). Out-of-bounds steps stay in place with zero-delta
    ///      arithmetic so no underflow or overflow occurs even in intermediate encrypted operations.
    function move(
        euint8 x,
        euint8 y,
        euint8 action
    ) internal returns (euint8 nx, euint8 ny) {
        euint8 normalized = normalize(action);
        nx = _stepAxis(x, normalized, ACTION_EAST, ACTION_WEST);
        ny = _stepAxis(y, normalized, ACTION_SOUTH, ACTION_NORTH);
    }

    function _stepAxis(
        euint8 coord,
        euint8 normalizedAction,
        uint8 incAction,
        uint8 decAction
    ) private returns (euint8) {
        euint8 zero = FHE.asEuint8(0);
        euint8 one = FHE.asEuint8(1);

        ebool canInc = FHE.and(
            FHE.eq(normalizedAction, incAction),
            FHE.lt(coord, MAX_COORD)
        );
        ebool canDec = FHE.and(
            FHE.eq(normalizedAction, decAction),
            FHE.gt(coord, MIN_COORD)
        );

        euint8 incStep = FHE.select(canInc, one, zero);
        euint8 decStep = FHE.select(canDec, one, zero);

        return FHE.sub(FHE.add(coord, incStep), decStep);
    }
}
