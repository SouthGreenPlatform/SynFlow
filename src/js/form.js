import * as toolkit from "../../toolkit/toolkit.js";
import { zoom } from "./draw.js";
import {
	handleFileUpload,
	extractAllGenomes,
	spinner,
	startRenderTimer,
	stopRenderTimer,
} from "./process.js";
import { updateFileMatrix } from "./matrix.js";
import { logActivity, showNotification } from "./main.js";
import { getOutGenomeNames, validateSyriOut, nameOutFiles } from "./out-import.mjs";
//mode de chargement des fichiers
export let fileUploadMode = ""; //  'remote' ou 'local'
export let fileOrderMode = ""; // 'allvsall', 'manual' ou 'chain'
export let jbrowseLinks = {}; //liste des lien jbrowse pour les genome sélectionnés dans "existing files"
export let anchorsFiles = [];
export let bedFiles = [];

// Sélection ordonnée
export let selectedGenomes = [];
export function setSelectedGenomes(genomes) {
	selectedGenomes = Array.from(genomes);
}

export async function createForm(navigationState = {}) {
	const study = navigationState.study || null;

	//if study param exists, do not display "Run analysis" and "Browse FTP" and  "Upload files" options.
	//only Exixting Files will be available to display the results of the study.
	//No study selector

	const form = document.createElement("form");
	form.setAttribute("id", "file-upload-form");

	// Créer un conteneur pour le titre qui reste toujours visible
	const headerBar = document.createElement("div");
	headerBar.style.cssText = `
        padding: 10px 15px;
        background-color: #f5f5f5;
        border-radius: 8px 8px 0 0;
        border-bottom: 1px solid #ddd;
        display: flex;
        justify-content: space-between;
        align-items: center;
        cursor: pointer;
    `;

	// Ajout du titre
	const title = document.createElement("h4");
	//study first letter uppercase and the rest lowercase
	title.textContent = study
		? `${study.charAt(0).toUpperCase() + study.slice(1).toLowerCase()} input files selection`
		: "Input Selection";
	title.style.margin = "0";
	headerBar.appendChild(title);

	// Ajout de l'icône de fermeture
	const chevronIcon = document.createElement("i");
	chevronIcon.className = "fas fa-chevron-up";
	chevronIcon.style.color = "#666";
	headerBar.appendChild(chevronIcon);

	// Créer un conteneur pour le contenu
	const formContent = document.createElement("div");
	formContent.setAttribute("id", "form-content");
	formContent.style.cssText = `
        background-color: white;
        transition: max-height 0.3s ease-out;
        overflow: hidden;
    `;

	// Event listener sur headerBar
	headerBar.addEventListener("click", (event) => {
		logActivity("Toggling form visibility");
		event.preventDefault();
		if (formContent.style.maxHeight === "0px" || !formContent.style.maxHeight) {
			formContent.style.maxHeight = "unset"; // Pour une animation fluide
			chevronIcon.className = "fas fa-chevron-up";
		} else {
			formContent.style.maxHeight = "0px";
			chevronIcon.className = "fas fa-chevron-down";
		}
	});

	// Container principal avec CSS Grid
	const gridContainer = document.createElement("div");
	gridContainer.classList.add("input-selection-layout");
	if (study) gridContainer.classList.add("input-selection-study");
	gridContainer.style.cssText = `
        display: grid;
        gap: 20px;
        padding: 20px;
        background-color: #f5f5f5;
        border-radius: 0 0 8px 8px;
    `;

	// Colonne 1 : Menu de sélection (masqué en mode study)
	const menuColumn = document.createElement("div");
	menuColumn.setAttribute("class", "menu-section");

	const allMenuItems = [
		{ id: "existing", icon: "fas fa-folder-open", text: "Existing Files" },
		{ id: "calculate", icon: "fas fa-cogs", text: "Run analysis" },
		{ id: "ftp", icon: "fas fa-network-wired", text: "Browse FTP" },
		{ id: "upload", icon: "fas fa-upload", text: "Upload Files" },
	];

	// Si un study est fourni, ne pas afficher le menu
	const menuItems = study ? [] : allMenuItems;

	menuItems.forEach((item) => {
		const menuItem = document.createElement("div");
		menuItem.style.cssText = `
            padding: 15px;
            margin: 5px 0;
            cursor: pointer;
            border-radius: 5px;
            transition: all 0.3s ease;
        `;
		menuItem.innerHTML = `<i class="${item.icon}"></i> ${item.text}`;
		menuItem.dataset.option = item.id;

		menuItem.addEventListener("click", async () => {
			logActivity(`Selected form option: ${item.text}`);
			// Retirer la classe active de tous les items
			menuColumn.querySelectorAll("div").forEach((div) => {
				div.style.backgroundColor = "transparent";
				div.style.color = "#000";
			});
			// Ajouter la classe active à l'item sélectionné
			menuItem.style.backgroundColor = "black";
			menuItem.style.color = "white";

			// Afficher le formulaire correspondant
			await showForm(item.id, navigationState);
		});

		menuColumn.appendChild(menuItem);
	});

	// Colonne 2 : Zone de contenu dynamique
	const contentColumn = document.createElement("div");
	contentColumn.setAttribute("id", "dynamic-content");
	contentColumn.style.cssText = `
        padding: 15px;
        background-color: white;
        border-radius: 5px;
        overflow: hidden;
        box-shadow: 0 0 5px rgba(0,0,0,0.1);
    `;

	// Ajout des colonnes au container (menu seulement si pas en mode study)
	if (!study) {
		gridContainer.appendChild(menuColumn);
	}
	gridContainer.appendChild(contentColumn);

	// Ajouter le bouton et le contenu au formulaire
	form.appendChild(headerBar);
	form.appendChild(formContent);
	formContent.appendChild(gridContainer);

	// Ajouter la classe active à l'item existing quand le menu est visible.
	if (!study) {
		const selectedItem = menuColumn.querySelector(
			`div[data-option="existing"]`,
		);
		selectedItem.style.backgroundColor = "black";
		selectedItem.style.color = "white";
	}

	return form;
}

// Fonction pour afficher le bon formulaire
export async function showForm(option, navigationState = {}) {
	const contentColumn = document.getElementById("dynamic-content");
	if (!contentColumn) {
		console.warn("contentColumn not found in DOM yet");
		return;
	}
	contentColumn.innerHTML = "";
	switch (option) {
		case "existing": {
			const existingController = createExistingFilesForm(navigationState);
			contentColumn.appendChild(existingController.element);
			await existingController.initialize();
			break;
		}
		case "upload":
			contentColumn.appendChild(createUploadSection());
			break;
		case "calculate":
			contentColumn.appendChild(createToolkitContainer());
			break;
		case "ftp":
			contentColumn.appendChild(createFTPSection(navigationState.toolkitId || null));
			break;
	}
}

//fonction hide form
export function hideForm() {
	const formContent = document.getElementById("form-content");
	if (formContent) {
		formContent.style.maxHeight = "0px";
		const chevronIcon = document.querySelector("#file-upload-form i");
		chevronIcon.className = "fas fa-chevron-down";
	}
}

// Fonction pour récupérer les répertoires Synflow depuis un fichier JSON
async function fetchSynflowDirectories() {
	const response = await fetch("public/data/config.json");
	if (!response.ok) throw new Error("Erreur lors du chargement du JSON");
	const dirs = await response.json();
	if (!Array.isArray(dirs)) throw new Error("Invalid Synflow catalog");
	return dirs;
}

// Fonction pour récupérer la liste des fichiers .out depuis un dossier distant
function fetchRemoteOutFileList(folder) {
	console.log("Fetching file list from FTP folder:", folder);
	let url = folder.trim();
	if (!url.endsWith("/")) {
		url += "/";
	}

	return fetch(url, {
		method: "GET",
		headers: {
			Accept: "text/html",
		},
	})
		.then((response) => {
			console.log(
				"Remote file list response status:",
				response.status,
				response.statusText,
				"for",
				url,
			);
			if (!response.ok)
				throw new Error(`Erreur ${response.status}: ${response.statusText}`);
			return response.text();
		})
		.then((html) => {
			const parser = new DOMParser();
			const doc = parser.parseFromString(html, "text/html");
			const links = Array.from(doc.querySelectorAll("a"));
			const files = links
				.map((link) => {
					const href = link.getAttribute("href");
					if (!href || href === "../") return null;
					if (href.endsWith(".out")) {
						return href;
					}
					return null;
				})
				.filter((name) => name !== null);
			console.log("Remote .out files found:", files.length, files);
			return files;
		});
}

// Fonction pour récupérer la liste de tous les fichiers depuis un dossier distant
function fetchRemoteAllFileList(folder) {
	console.log("Fetching all files from remote folder:", folder);
	// Normalise l'URL pour s'assurer qu'elle se termine par un /
	let url = folder.trim();
	if (!url.endsWith("/")) {
		url += "/";
	}
	return fetch(url, {
		method: "GET",
		headers: {
			Accept: "text/html",
		},
	})
		.then((response) => {
			if (!response.ok)
				throw new Error(`Erreur ${response.status}: ${response.statusText}`);
			return response.text();
		})
		.then((html) => {
			// Parse le HTML pour extraire les liens vers les fichiers .out
			const parser = new DOMParser();
			const doc = parser.parseFromString(html, "text/html");
			const links = Array.from(doc.querySelectorAll("a"));

			// Filtre les fichiers parents seulement
			const files = links
				.map((link) => {
					const href = link.getAttribute("href");
					// Ignore le lien parent (..)
					if (!href || href === "../") return null;
					//ignore les dossiers (ceux qui se terminent par /)
					if (href.endsWith("/")) return null;
					return href;
				})
				.filter((name) => name !== null);

			return files;
		});
}

export function updateChainDiv() {
	const chainDiv = document.getElementById("selected-chain");
	if (chainDiv) {
		if (selectedGenomes.length > 0) {
			chainDiv.innerHTML = `<b>Selected chain :</b> <br>${selectedGenomes.join(" &rarr; ")}`;
		} else {
			chainDiv.innerHTML = "";
		}
	}
}

function replaceExistingSelectedGenomes(genomes, fileListDiv) {
	setSelectedGenomes(genomes);
	if (fileListDiv) {
		fileListDiv.querySelectorAll(".genome-item").forEach((item) => {
			const isSelected = selectedGenomes.includes(item.dataset.fileName);
			item.style.background = isSelected ? "grey" : "";
			item.style.color = isSelected ? "#fff" : "";
		});
	}
	updateChainDiv();
}

// Cree le formulaire pour sélectionner les fichiers existants
function createExistingFilesForm(navigationState = {}) {
	const activeStudy = navigationState.study || null;
	const requestedAccessions = Array.isArray(navigationState.accessions)
		? Array.from(navigationState.accessions)
		: null;
	// Mark the URL request as consumed before any asynchronous loading starts.
	navigationState.accessions = null;

	//Crée un conteneur pour le form + le help
	const existingSection = document.createElement("div");
	existingSection.setAttribute("id", "existing-file-form");
	existingSection.style.display = "flex";
	existingSection.style.gap = "20px";

	const existingFormContainer = document.createElement("div");
	existingFormContainer.style.flex = "1";

	//If study : no title, else display title
	if (!activeStudy) {
		const title = document.createElement("h5");
		title.textContent = "Select Study";
		title.style.marginBottom = "10px";
		existingFormContainer.appendChild(title);
	}

	// Sélecteur de dossier (dataset) - masqué si activeStudy
	const folderSelect = document.createElement("select");
	folderSelect.setAttribute("id", "remote-folder-select");
	folderSelect.style.width = "100%";
	folderSelect.style.marginBottom = "10px";
	if (activeStudy) {
		folderSelect.style.display = "none";
	}
	existingFormContainer.appendChild(folderSelect);

	// Liste cliquable des génomes
	const fileListDiv = document.createElement("div");
	fileListDiv.setAttribute("id", "existing-files-list");
	fileListDiv.style.maxHeight = "180px";
	fileListDiv.style.overflowY = "auto";
	fileListDiv.style.border = "1px solid #ccc";
	fileListDiv.style.padding = "5px";
	existingFormContainer.appendChild(fileListDiv);

	// Affichage de la chaîne sélectionnée
	const chainDiv = document.createElement("div");
	chainDiv.setAttribute("id", "selected-chain");
	chainDiv.style.marginTop = "15px";
	chainDiv.style.fontSize = "0.95em";
	chainDiv.style.color = "#333";
	existingFormContainer.appendChild(chainDiv);

	function showExistingError(message, clearList = false) {
		if (clearList) {
			fileListDiv.textContent = message;
			fileListDiv.style.color = "#721c24";
		}
		chainDiv.textContent = message;
		showNotification(message, "error");
	}

	async function loadFiles(folder) {
		fileListDiv.innerHTML = "";
		fileListDiv.style.color = "";
		replaceExistingSelectedGenomes([], fileListDiv);
		updateFileMatrix([]);

		if (!folder) {
			const message = activeStudy
				? `Study "${activeStudy}" is not available. The visualization link was not opened.`
				: "Available studies could not be loaded. The visualization link was not opened.";
			showExistingError(message, true);
			return null;
		}

		try {
			const files = await fetchRemoteAllFileList(folder);
			const genomes = extractAllGenomes(files);
			populateGenomeList(genomes, fileListDiv);
			updateFileMatrix(files);
			return { files, genomes };
		} catch (error) {
			console.warn("Remote dataset unavailable:", folder, error);
			const message = activeStudy
				? `The comparison files for study "${activeStudy}" could not be loaded.`
				: "The comparison files for the selected study could not be loaded.";
			showExistingError(message, true);
			return null;
		}
	}

	const clearButton = document.createElement("button");
	clearButton.setAttribute("type", "button");
	clearButton.classList.add("btn-simple");
	clearButton.textContent = "Clear Selection";
	clearButton.style.marginTop = "10px";
	clearButton.addEventListener("click", () => {
		logActivity("Clearing selected genomes");
		replaceExistingSelectedGenomes([], fileListDiv);
	});
	existingFormContainer.appendChild(clearButton);

	const loadButton = document.createElement("button");
	loadButton.setAttribute("type", "button");
	loadButton.classList.add("btn-magic");
	loadButton.setAttribute("id", "submit-existing");
	loadButton.textContent = "Draw";
	loadButton.style.marginTop = "10px";
	existingFormContainer.appendChild(loadButton);

	const isSafeComparisonFileName = (fileName) =>
		/^[A-Za-z0-9._-]+\.out$/.test(fileName);

	async function drawExistingChain(genomes = selectedGenomes) {
		const orderedGenomes = Array.from(genomes);
		logActivity(
			"Loading existing files for selected genomes: " +
				orderedGenomes.join(", "),
		);

		if (orderedGenomes.length < 2) {
			chainDiv.textContent =
				"Please select at least 2 genomes to construct a chain.";
			return false;
		}

		const folder = folderSelect.value.trim();
		let allFiles;
		try {
			allFiles = await fetchRemoteOutFileList(folder);
		} catch (error) {
			console.error("Error fetching remote file list:", error);
			const message = activeStudy
				? `The comparison files for study "${activeStudy}" could not be loaded.`
				: "The comparison files for the selected study could not be loaded.";
			showExistingError(message);
			return false;
		}

		const allFilesTrimmed = new Set(allFiles.map((file) => file.trim()));
		const neededFiles = [];
		const missingFiles = [];
		for (let i = 0; i < orderedGenomes.length - 1; i++) {
			const fileName = `${orderedGenomes[i]}_${orderedGenomes[i + 1]}.out`;
			if (allFilesTrimmed.has(fileName)) {
				neededFiles.push(fileName);
			} else {
				missingFiles.push(fileName);
			}
		}

		if (missingFiles.length > 0) {
			const message = `Missing comparison file(s): ${missingFiles.join(", ")}.`;
			showExistingError(message);
			return false;
		}

		if (neededFiles.some((fileName) => !isSafeComparisonFileName(fileName))) {
			showExistingError(
				"The requested comparison contains an invalid file name.",
			);
			return false;
		}

		let renderStarted = false;
		try {
			const target = document.getElementById("spinner");
			spinner.setStep(
				`Downloading ${neededFiles.length} comparison files...`,
				12,
			);
			startRenderTimer({
				action: "draw-click",
				mode: "existing",
				selectedGenomes: orderedGenomes.length,
			});
			renderStarted = true;
			spinner.spin(target);
			fileUploadMode = "remote";

			const folderWithSlash = folder.endsWith("/") ? folder : `${folder}/`;
			const files = await Promise.all(
				neededFiles.map(async (fileName) => {
					try {
						const response = await fetch(`${folderWithSlash}${fileName}`);
						if (!response.ok) {
							const error = new Error(`HTTP ${response.status}`);
							error.fileName = fileName;
							throw error;
						}
						const text = await response.text();
						return new File([text], fileName, { type: "text/plain" });
					} catch (error) {
						error.fileName = fileName;
						throw error;
					}
				}),
			);

			spinner.setStep("Searching optional files...", 15);
			await searchAdditionalFiles(orderedGenomes, files, folder);

			const dataTransfer = new DataTransfer();
			files.forEach((file) => dataTransfer.items.add(file));

			const visualizationContainer = document.getElementById("viz");
			visualizationContainer.innerHTML = "";
			d3.select("#info").html("");
			d3.select("#viz").call(zoom);
			d3.select("#viz").append("g").attr("id", "zoomGroup");
			handleFileUpload(
				dataTransfer.files,
				bedFiles,
				orderedGenomes,
				neededFiles,
			);
			return true;
		} catch (error) {
			if (renderStarted) {
				stopRenderTimer({ failed: true });
				spinner.stop();
			}
			const message = error.fileName
				? `A required comparison file could not be downloaded: ${error.fileName}.`
				: activeStudy
					? `The comparison files for study "${activeStudy}" could not be loaded.`
					: "The comparison files for the selected study could not be loaded.";
			console.error("Error preparing existing visualization:", error);
			showExistingError(message);
			return false;
		}
	}

	loadButton.addEventListener("click", () => {
		drawExistingChain();
	});

	folderSelect.addEventListener("change", (event) => {
		loadFiles(event.target.value);
	});

	// Container pour l'aide (partie droite) - masqué en mode study
	if (!activeStudy) {
		const existingHelpContainer = document.createElement("div");
		existingHelpContainer.style.flex = "0 0 45%";
		existingHelpContainer.style.padding = "15px";
		existingHelpContainer.style.backgroundColor = "#f8f9fa";
		existingHelpContainer.style.borderRadius = "5px";
		existingHelpContainer.style.border = "1px solid #dee2e6";
		existingHelpContainer.style.maxHeight = "600px";
		existingHelpContainer.style.overflowY = "auto";

		existingHelpContainer.innerHTML = `
            <h5>About the studies</h5>
            <div style="margin-top: 15px;">
                <p>
                    The available files come from analyses performed on several organisms using the <b>Synflow workflow</b>.
                    See the
                    <a href="https://synflow.readthedocs.io/en/latest/" target="_blank">Synflow documentation</a>.
                </p>
                <h6>How to select files</h6>
                <ul style="padding-left: 20px;">
                    <li>Select a study from the dropdown menu to view the available accessions.</li>
                    <li>Click on every accession you want to include in the chain. The order of selection matters.</li>
                </ul>
            </div>
        `;

		existingSection.appendChild(existingFormContainer);
		existingSection.appendChild(existingHelpContainer);
	} else {
		existingSection.appendChild(existingFormContainer);
	}

	return {
		element: existingSection,
		async initialize() {
			const requested = requestedAccessions ? Array.from(requestedAccessions) : null;
			let remoteFolders;
			try {
				remoteFolders = await fetchSynflowDirectories();
			} catch (error) {
				console.error("Error fetching Synflow catalog:", error);
				showExistingError(
					"Available studies could not be loaded. The visualization link was not opened.",
					true,
				);
				return;
			}

			const validFolders = remoteFolders.filter(
				({ organism, url }) =>
					typeof organism === "string" && typeof url === "string" && url.trim(),
			);
			if (validFolders.length === 0) {
				showExistingError(
					"Available studies could not be loaded. The visualization link was not opened.",
					true,
				);
				return;
			}

			let selectedStudyUrl = null;
			validFolders.forEach(({ organism, url }) => {
				const option = document.createElement("option");
				option.value = url;
				option.textContent =
					organism.charAt(0).toUpperCase() + organism.slice(1).toLowerCase();
				folderSelect.appendChild(option);
				if (
					activeStudy &&
					organism.toLowerCase() === activeStudy.toLowerCase()
				) {
					selectedStudyUrl = url;
				}
			});

			if (activeStudy && !selectedStudyUrl) {
				showExistingError(
					`Study "${activeStudy}" is not available. The visualization link was not opened.`,
					true,
				);
				return;
			}

			const initialFolder = selectedStudyUrl || validFolders[0].url;
			folderSelect.value = initialFolder;
			const loaded = await loadFiles(initialFolder);
			if (!requested || !loaded) return;

			const missing = requested.filter(
				(accession) => !loaded.genomes.includes(accession),
			);
			if (missing.length > 0) {
				replaceExistingSelectedGenomes([], fileListDiv);
				const message = `The following accessions are not available in study "${activeStudy}": ${missing.join(", ")}.`;
				showExistingError(message);
				return;
			}

			replaceExistingSelectedGenomes(requested, fileListDiv);
			await drawExistingChain(requested);
		},
	};
}

// Fonction helper pour créer la section upload (votre code existant)
function createUploadSection() {
	const uploadSection = document.createElement("div");
	uploadSection.classList.add("local-upload-layout");

	const formContainer = document.createElement("div");
	formContainer.classList.add("local-upload-main");

	const helpContainer = document.createElement("aside");
	helpContainer.classList.add("local-upload-help");
	helpContainer.setAttribute("aria-labelledby", "local-upload-help-title");
	const helpContent = document.createElement("div");
	helpContent.classList.add("local-upload-help-content");
	helpContent.tabIndex = 0;
	helpContent.setAttribute("aria-label", "File requirements and examples");
	helpContainer.appendChild(helpContent);

	// Contenu de l'aide
	helpContent.innerHTML = `
        <h5 id="local-upload-help-title">File Requirements</h5>
        <div>
            <h6>SyRI output files (.out)</h6>
            <ul>
                <li>Files must be in SyRI output format. <a href="https://schneebergerlab.github.io/syri/fileformat.html" target="_blank" rel="noopener noreferrer">See the SyRI documentation</a></li>
                <li>The file names should follow the pattern: <strong>ref-genome_query-genome.out</strong></li>
                <li>A misnamed file is checked before loading: a single comparison uses reference/query; batches let you enter the genome names.</li>
                <li>Files can be chained for multiple genome comparisons (chain mode), or you can upload all possible pairs (all vs all mode).</li>
            </ul>

            <div class="local-upload-help-example">
                <strong>Example chain for 4 genomes:</strong>
                <ul>
                    <li>A-thaliana_C-rubella.out</li>
                    <li>C-rubella_B-rapa.out</li>
                    <li>B-rapa_O-sativa.out</li>
                </ul>
                <p>
                    This will create a visualization chain: A-thaliana → C-rubella → B-rapa → O-sativa
                </p>
            </div>
            <div class="local-upload-help-example">
                <strong>All vs all for 4 genomes:</strong>
                <div class="local-upload-help-pairs">
                    <ul>
                        <li>A-thaliana_C-rubella.out</li>
                        <li>C-rubella_A-thaliana.out</li>
                        <li>A-thaliana_B-rapa.out</li>
                        <li>B-rapa_A-thaliana.out</li>
                        <li>A-thaliana_O-sativa.out</li>
                        <li>O-sativa_A-thaliana.out</li>
                    </ul>
                    <ul>
                        <li>C-rubella_B-rapa.out</li>
                        <li>B-rapa_C-rubella.out</li>
                        <li>C-rubella_O-sativa.out</li>
                        <li>O-sativa_C-rubella.out</li>
                        <li>B-rapa_O-sativa.out</li>
                        <li>O-sativa_B-rapa.out</li>
                    </ul>
                </div>
                <p>
                    If all possible pairs are detected, you will be asked to select the order of genomes for the visualization chain.
                </p>
            </div>
        </div>
    `;

	// Container for the file inputs and legend
	const inputContainer = document.createElement("div");
	inputContainer.setAttribute("id", "input-container");
	inputContainer.classList.add("local-upload-input");

	// Container for band files
	const bandContainer = document.createElement("div");
	bandContainer.classList.add("local-upload-files");

	const bandH5 = document.createElement("h5");
	bandH5.textContent = "Upload Syri output files";

	const bandInput = document.createElement("input");
	bandInput.setAttribute("type", "file");
	bandInput.setAttribute("id", "band-files");
	bandInput.setAttribute("name", "band-files");
	bandInput.setAttribute("multiple", true);
	//fichiers acceptés = out bed anchors json
	bandInput.setAttribute("accept", ".out,.bed,.anchors,.json");
	bandInput.style.display = "none"; // Cache l'input file par défaut

	// Créer un bouton personnalisé
	const customButton = document.createElement("button");
	customButton.type = "button";
	customButton.classList.add("btn-simple");
	customButton.textContent = "Select Files";

	// Div pour afficher les fichiers sélectionnés
	const fileLabel = document.createElement("span");
	fileLabel.textContent = "No files chosen";
	fileLabel.classList.add("local-upload-file-count");

	// Event listener pour le bouton personnalisé
	customButton.addEventListener("click", () => {
		bandInput.click();
	});

	const uploadStatus = document.createElement("p");
	uploadStatus.id = "local-upload-status";
	uploadStatus.classList.add("local-upload-status");
	uploadStatus.setAttribute("aria-live", "polite");
	const repairPanel = document.createElement("div");
	repairPanel.id = "out-name-repair";
	repairPanel.hidden = true;
	repairPanel.classList.add("upload-name-repair");

	let originalFiles = [];
	let preparedFiles = null;
	let validationResults = new Map();
	let selectionId = 0;
	let preparationId = 0;
	const annexNote = "Optional BED and anchors files must match the chosen genome names.";
	const isCurrentSelection = (id) => id === selectionId && uploadSection.isConnected;
	const hasAnnexes = () => originalFiles.some((file) => /\.(bed|anchors|json)$/.test(file.name));

	function invalidatePreparation() {
		preparationId++;
		preparedFiles = null;
		submitButton.disabled = true;
		selectedGenomes = [];
		fileOrderMode = "";
		genomeSelection.replaceChildren();
		updateChainDiv();
		updateFileMatrix([]);
		bedFiles = [];
		anchorsFiles = [];
		jbrowseLinks = {};
	}

	async function prepareSelection(namesByFile, { manualOrder = false, warning = "" } = {}) {
		const currentSelection = selectionId;
		const currentPreparation = ++preparationId;
		const files = nameOutFiles(originalFiles, namesByFile);
		let links = {};
		const jbrowseFile = files.find((file) => file.name.endsWith(".json"));
		if (jbrowseFile) {
			try {
				const text = await jbrowseFile.text();
				if (!isCurrentSelection(currentSelection) || currentPreparation !== preparationId) return;
				links = JSON.parse(text);
			} catch (error) {
				if (!isCurrentSelection(currentSelection) || currentPreparation !== preparationId) return;
				console.log("Error parsing jbrowse_link.json:", error);
			}
		}
		if (!isCurrentSelection(currentSelection) || currentPreparation !== preparationId) return;
		preparedFiles = files;
		jbrowseLinks = links;
		anchorsFiles = files.filter((file) => file.name.endsWith(".anchors"));
		bedFiles = files.filter((file) => file.name.endsWith(".bed"));
		updateFileList(files, { manualOrder });
		updateFileMatrix(files);
		uploadStatus.textContent = "";
		submitButton.disabled = false;
		if (warning) showNotification(warning, "warning");
	}

	function showNameRepair(files) {
		repairPanel.hidden = false;
		const warning = document.createElement("div");
		warning.classList.add("upload-name-warning");
		warning.setAttribute("role", "status");
		const warningIcon = document.createElement("i");
		warningIcon.className = "fas fa-exclamation-triangle";
		warningIcon.setAttribute("aria-hidden", "true");
		const warningText = document.createElement("div");
		const warningTitle = document.createElement("h6");
		warningTitle.textContent = "Genome names required";
		const explanation = document.createElement("p");
		explanation.textContent = "Some .out filenames do not identify their reference and query genomes. Their contents are valid. Enter the genome names for each file before continuing.";
		warningText.append(warningTitle, explanation);
		warning.append(warningIcon, warningText);
		repairPanel.appendChild(warning);
		const guidance = document.createElement("p");
		guidance.id = "out-name-guidance";
		guidance.classList.add("upload-name-guidance");
		guidance.textContent = "Use letters, numbers, dots or hyphens. Use hyphens instead of spaces or underscores in compound names.";
		repairPanel.appendChild(guidance);
		if (hasAnnexes()) {
			const note = document.createElement("p");
			note.classList.add("upload-name-guidance");
			note.textContent = annexNote;
			repairPanel.appendChild(note);
		}
		const repairStatus = document.createElement("p");
		repairStatus.setAttribute("aria-live", "polite");
		repairStatus.id = "out-name-status";
		repairStatus.classList.add("upload-name-status");
		repairStatus.classList.add("text-danger");
		const fieldsByFile = new Map();
		files.forEach((file, index) => {
			const row = document.createElement("fieldset");
			row.classList.add("upload-name-card");
			const legend = document.createElement("legend");
			legend.textContent = file.name;
			row.appendChild(legend);
			const fieldsContainer = document.createElement("div");
			fieldsContainer.classList.add("upload-name-fields");
			row.appendChild(fieldsContainer);
			const fields = {};
			for (const [key, labelText] of [["reference", "Reference genome"], ["query", "Query genome"]]) {
				const field = document.createElement("div");
				field.classList.add("upload-name-field");
				const label = document.createElement("label");
				const input = document.createElement("input");
				input.type = "text";
				input.id = `out-${key}-${selectionId}-${index}`;
				input.name = `${key}-${index}`;
				input.value = key;
				input.classList.add("form-control");
				input.setAttribute("aria-describedby", "out-name-guidance out-name-status");
				input.autocomplete = "off";
				input.spellcheck = false;
				label.htmlFor = input.id;
				label.textContent = labelText;
				input.addEventListener("input", () => {
					invalidatePreparation();
					repairStatus.textContent = "Apply names again before drawing.";
				});
				field.append(label, input);
				fieldsContainer.appendChild(field);
				fields[key] = input;
			}
			fieldsByFile.set(file, fields);
			repairPanel.appendChild(row);
		});
		const applyButton = document.createElement("button");
		applyButton.type = "button";
		applyButton.classList.add("btn-simple", "upload-apply-names");
		applyButton.textContent = "Apply names";
		applyButton.addEventListener("click", async () => {
			invalidatePreparation();
			repairStatus.textContent = "";
			const currentSelection = selectionId;
			const names = new Map(Array.from(fieldsByFile, ([file, fields]) => [
				file, { reference: fields.reference.value, query: fields.query.value },
			]));
			try {
				await prepareSelection(names, { manualOrder: true });
			} catch (error) {
				if (isCurrentSelection(currentSelection)) repairStatus.textContent = error.message;
			}
		});
		const actions = document.createElement("div");
		actions.classList.add("upload-name-actions");
		actions.append(applyButton, repairStatus);
		repairPanel.appendChild(actions);
	}

	bandInput.addEventListener("change", async () => {
		const currentSelection = ++selectionId;
		originalFiles = Array.from(bandInput.files);
		validationResults = new Map();
		repairPanel.replaceChildren();
		repairPanel.hidden = true;
		invalidatePreparation();
		const fileCounts = { out: 0, bed: 0, anchors: 0, json: 0 };
		for (const file of originalFiles) {
			const ext = file.name.split(".").pop();
			if (Object.hasOwn(fileCounts, ext)) fileCounts[ext]++;
		}
		const details = Object.entries(fileCounts)
			.filter(([, count]) => count > 0)
			.map(([ext, count]) => `${count} ${ext} file(s)`);
		fileLabel.textContent = originalFiles.length
			? `${originalFiles.length} file(s) selected (${details.join(", ")})`
			: "No files chosen";
		const outFiles = originalFiles.filter((file) => file.name.endsWith(".out"));
		if (!outFiles.length) {
			uploadStatus.textContent = "Please select at least one .out file.";
			return;
		}
		const misnamedFiles = outFiles.filter((file) => !getOutGenomeNames(file.name));
		uploadStatus.textContent = misnamedFiles.length ? "Checking SyRI content..." : "";
		for (const file of misnamedFiles) {
			try {
				if (!validationResults.has(file)) {
					await validateSyriOut(file);
					if (!isCurrentSelection(currentSelection)) return;
					validationResults.set(file, true);
				}
			} catch (error) {
				if (!isCurrentSelection(currentSelection)) return;
				validationResults.set(file, error);
				uploadStatus.textContent = `Cannot load "${file.name}": ${error.message}`;
				return;
			}
		}
		if (!isCurrentSelection(currentSelection)) return;
		uploadStatus.textContent = "";
		if (outFiles.length > 1 && misnamedFiles.length) {
			showNameRepair(misnamedFiles);
			return;
		}
		const names = new Map();
		let warning = "";
		if (misnamedFiles.length) {
			const file = misnamedFiles[0];
			names.set(file, { reference: "reference", query: "query" });
			warning = `The file "${file.name}" does not follow the reference_query.out naming convention. Its content is valid. SynFlow will use "reference" and "query" as genome names (reference_query.out). Your original file is unchanged.`;
			if (hasAnnexes()) warning += ` ${annexNote}`;
		}
		try {
			await prepareSelection(names, { warning });
		} catch (error) {
			if (isCurrentSelection(currentSelection)) uploadStatus.textContent = error.message;
		}
	});

	bandContainer.appendChild(bandH5);
	const filePicker = document.createElement("div");
	filePicker.classList.add("local-upload-file-picker");
	filePicker.append(bandInput, customButton, fileLabel);
	bandContainer.appendChild(filePicker);

	// Append containers to input container
	inputContainer.appendChild(bandContainer);

	//affiche la chain
	const chainDiv = document.createElement("div");
	chainDiv.setAttribute("id", "selected-chain");
	chainDiv.style.marginTop = "15px";
	chainDiv.style.fontSize = "0.95em";
	chainDiv.style.color = "#333";
	const genomeSelection = document.createElement("div");
	genomeSelection.id = "local-genome-selection";

	// Submit button
	const submitButton = document.createElement("button");
	submitButton.setAttribute("type", "button");
	submitButton.classList.add("btn-magic");
	submitButton.setAttribute("style", "margin-bottom:20px");
	submitButton.setAttribute("id", "submit-local");
	submitButton.style.marginLeft = "10px";
	submitButton.textContent = "Draw";
	submitButton.disabled = true;

	submitButton.addEventListener("click", () => {
		if (!preparedFiles) return;
		if (selectedGenomes.length < 2) {
			chainDiv.textContent = "Please select at least 2 genomes to construct a chain.";
			return;
		}
		const filesByName = new Map(preparedFiles.map((file) => [file.name, file]));
		const neededFiles = [];
		const missingFiles = [];
		for (let i = 0; i < selectedGenomes.length - 1; i++) {
			const fileName = `${selectedGenomes[i]}_${selectedGenomes[i + 1]}.out`;
			if (filesByName.has(fileName)) neededFiles.push(fileName);
			else missingFiles.push(fileName);
		}
		if (missingFiles.length) {
			chainDiv.textContent = `Missing file(s): ${missingFiles.join(", ")}`;
			return;
		}

		logActivity("Loading uploaded files for selected genomes: " + selectedGenomes.join(", "));
		const target = document.getElementById("spinner");
		spinner.setStep("Loading files...", 10);
		spinner.spin(target);
		fileUploadMode = "local";
		document.getElementById("viz").innerHTML = "";
		d3.select("#info").html("");
		d3.select("#viz").call(zoom);
		d3.select("#viz").append("g").attr("id", "zoomGroup");

		if (fileOrderMode === "allvsall" || fileOrderMode === "manual") {
			const filesToSend = neededFiles.map((name) => filesByName.get(name));
			handleFileUpload(filesToSend, null, selectedGenomes, neededFiles);
		} else {
			handleFileUpload(preparedFiles, null, selectedGenomes);
		}
	});


	// Boutons
	const buttonContainer = document.createElement("div");
	buttonContainer.style.marginTop = "20px";
	buttonContainer.appendChild(submitButton);

	// Assemblage final
	formContainer.appendChild(inputContainer);
	formContainer.appendChild(uploadStatus);
	formContainer.appendChild(repairPanel);
	formContainer.appendChild(genomeSelection);
	formContainer.appendChild(chainDiv);
	formContainer.appendChild(buttonContainer);

	uploadSection.appendChild(formContainer);
	uploadSection.appendChild(helpContainer);

	return uploadSection;
}

//
//      ///////////    /////////////    ////////////
//     //                  //          //        //
//    /////               //          ////////////
//   //                  //          //
//  //                  //          //
//

export function createFTPSection(toolkitIDFromURL = null) {
	// Section principale
	const ftpSection = document.createElement("div");
	ftpSection.setAttribute("id", "ftp-section");
	ftpSection.style.display = "flex";
	ftpSection.style.gap = "20px";

	// Partie gauche : formulaire FTP
	const formContainer = document.createElement("div");
	formContainer.style.flex = "1";

	const title = document.createElement("h5");
	title.textContent = "Import files from FTP";
	title.style.marginBottom = "10px";
	formContainer.appendChild(title);
	const isToolkitResultPage =
		typeof toolkitIDFromURL === "string" &&
		/^toolkit_[A-Za-z0-9_-]+$/.test(toolkitIDFromURL);

	if (isToolkitResultPage) {
		const toolkitResultURL = new URL(globalThis.location.href);
		toolkitResultURL.searchParams.set("id", toolkitIDFromURL);
		toolkitResultURL.hash = "";

		const retentionNotice = document.createElement("div");
		retentionNotice.id = "toolkit-retention-notice";
		retentionNotice.style.cssText =
			"display:flex;align-items:center;gap:10px;margin-bottom:10px;padding:10px 12px;background:#eaf3ff;border:1px solid #9ec5fe;border-radius:5px;color:#084298;";

		const retentionText = document.createElement("span");
		retentionText.textContent =
			"Toolkit results are available through this link for 10 days.";
		retentionNotice.appendChild(retentionText);

		const copyResultButton = document.createElement("button");
		copyResultButton.type = "button";
		copyResultButton.id = "copy-toolkit-result-url";
		copyResultButton.textContent = "Copy result URL";
		copyResultButton.style.cssText =
			"padding:4px 10px;border:1px solid #084298;border-radius:4px;background:#fff;color:#084298;cursor:pointer;white-space:nowrap;";
		copyResultButton.addEventListener("click", async () => {
			logActivity("Copying toolkit result URL to clipboard");
			try {
				await navigator.clipboard.writeText(toolkitResultURL.toString());
				copyResultButton.textContent = "Copied!";
				setTimeout(() => {
					copyResultButton.textContent = "Copy result URL";
				}, 1500);
			} catch {
				copyResultButton.textContent = "Copy failed";
				setTimeout(() => {
					copyResultButton.textContent = "Copy result URL";
				}, 1500);
			}
		});
		retentionNotice.appendChild(copyResultButton);
		formContainer.appendChild(retentionNotice);
	}

	// Champ d'URL FTP
	const ftpInput = document.createElement("input");
	ftpInput.setAttribute("type", "text");
	ftpInput.setAttribute("id", "ftp-input");
	ftpInput.setAttribute("placeholder", "Paste FTP folder URL here");
	ftpInput.style.width = "100%";
	ftpInput.style.marginBottom = "5px";
	formContainer.appendChild(ftpInput);

	const exampleLink = document.createElement("a");
	exampleLink.setAttribute(
		"href",
		"https://synflow.southgreen.fr/bank/banana/",
	);
	exampleLink.setAttribute("target", "_blank");
	exampleLink.textContent =
		"Example: https://synflow.southgreen.fr/bank/banana/";
	exampleLink.style.display = "block";
	exampleLink.style.marginBottom = "10px";
	exampleLink.style.color = "grey";
	exampleLink.style.fontSize = "0.9em";
	exampleLink.style.fontStyle = "italic";
	exampleLink.style.textDecoration = "none";
	exampleLink.addEventListener("click", (event) => {
		logActivity("Filling FTP input with example link");
		event.preventDefault(); // Empêche le comportement par défaut du lien
		ftpInput.value = exampleLink.href; // Remplit le champ d'URL avec l'exemple
	});
	formContainer.appendChild(exampleLink);

	// Conteneur pour les boutons Fetch et Download
	const buttonContainer = document.createElement("div");
	buttonContainer.style.display = "flex";
	buttonContainer.style.gap = "10px";
	buttonContainer.style.flexWrap = "wrap";
	buttonContainer.style.marginBottom = "10px";

	// Bouton pour charger la liste des fichiers
	const fetchButton = document.createElement("button");
	fetchButton.setAttribute("type", "button");
	fetchButton.setAttribute("id", "fetch-ftp-button");
	fetchButton.classList.add("btn-simple");
	fetchButton.textContent = "Fetch Files";
	buttonContainer.appendChild(fetchButton);

	// Bouton pour télécharger les fichiers toolkit (caché par défaut)
	const downloadButton = document.createElement("a");
	downloadButton.classList.add("btn-simple");
	downloadButton.textContent = "Download output files (.zip)";
	// downloadButton.style.display = "inline-block";
	// downloadButton.style.padding = "6px 12px";
	downloadButton.style.backgroundColor = "#555";
	downloadButton.style.color = "#fff";
	downloadButton.style.textDecoration = "none";
	buttonContainer.appendChild(downloadButton);

	formContainer.appendChild(buttonContainer);

	// Liste des fichiers .out trouvés
	const fileListDiv = document.createElement("div");
	fileListDiv.setAttribute("id", "ftp-files-list");
	fileListDiv.style.maxHeight = "180px";
	fileListDiv.style.overflowY = "auto";
	fileListDiv.style.border = "1px solid #ccc";
	fileListDiv.style.padding = "5px";
	fileListDiv.style.display = "none";
	formContainer.appendChild(fileListDiv);

	// Affichage de la chaîne sélectionnée
	const chainDiv = document.createElement("div");
	chainDiv.setAttribute("id", "selected-chain-ftp");
	chainDiv.style.marginTop = "15px";
	chainDiv.style.fontSize = "0.95em";
	chainDiv.style.color = "#333";
	formContainer.appendChild(chainDiv);

	// Bouton pour lancer la visualisation
	const drawButton = document.createElement("button");
	drawButton.setAttribute("type", "button");
	drawButton.setAttribute("id", "submit-ftp");
	drawButton.classList.add("btn-magic");
	drawButton.textContent = "Draw";
	drawButton.style.marginTop = "10px";
	formContainer.appendChild(drawButton);

	// Sélection ordonnée
	let ftpSelectedGenomes = [];
	let comparisonSources = {};

	fetchButton.addEventListener("click", async () => {
		logActivity("Fetching files from FTP: " + ftpInput.value.trim());

		fileListDiv.innerHTML = "";
		fileListDiv.style.display = "block";

		ftpSelectedGenomes = [];
		comparisonSources = {};
		chainDiv.innerHTML = "";

		const folder = ftpInput.value.trim();
		// Parse the folder URL and recognize only same-origin result directories.
		let folderURL;
		try {
			folderURL = new URL(folder);
		} catch {
			fileListDiv.innerHTML =
				'<span style="color:red;">Please enter a valid HTTP(S) folder URL.</span>';
			return;
		}
		if (!["http:", "https:"].includes(folderURL.protocol)) {
			fileListDiv.innerHTML =
				'<span style="color:red;">Invalid URL scheme</span>';
			return;
		}

		const toolkitID = toolkit.getToolkitIDFromResultURL(folder);
		const isToolkitResult = !!toolkitID;
		const openedFromToolkitResult = Boolean(toolkitIDFromURL);
		if (openedFromToolkitResult && !isToolkitResult) {
			fileListDiv.innerHTML =
				'<span style="color:red;">Result folders must use this page origin and a valid toolkit ID.</span>';
			return;
		}

		if (isToolkitResult) {
			downloadButton.href = new URL(
				`/download-toolkit/${encodeURIComponent(toolkitID)}`,
				toolkit.getBackendURL(),
			).toString();
			downloadButton.style.display = "none";
			downloadButton.style.backgroundColor = "#555";
			downloadButton.style.color = "#fff";
			downloadButton.style.pointerEvents = "none";
			downloadButton.title = "Output files not yet available";
		} else {
			downloadButton.removeAttribute("href");
			downloadButton.style.display = "none";
			downloadButton.style.pointerEvents = "none";
		}


		try {
			const files = await fetchRemoteAllFileList(folder);

			// Met à jour la matrice avec les fichiers récupérés
			updateFileMatrix(files);

			// Récupère le stdout.txt si c'est un résultat toolkit
			if (isToolkitResult) {
				try {
					const logUrl = folder.replace(/\/$/, "") + "/stdout.txt";
					const logResponse = await fetch(logUrl);
					if (logResponse.ok) {
						const logText = await logResponse.text();
						comparisonSources = parseComparisonSources(logText);
						console.log("Comparison sources:", comparisonSources);
					}
				} catch (e) {
					console.log("No stdout.txt found or parse error", e);
				}
			}

			const outFiles = Array.from(files).filter((file) => {
				const fileName = typeof file === "string" ? file : file.name;
				return fileName.endsWith(".out");
			});

			// Active le bouton download si des fichiers .out sont trouvés et que c'est un toolkit
			if (isToolkitResult && outFiles.length > 0) {
				downloadButton.style.display = "inline-block";
				downloadButton.style.backgroundColor = "#555";
				downloadButton.style.pointerEvents = "auto";
				downloadButton.title = "";
			}

			if (outFiles.length === 0) {
				fileListDiv.innerHTML =
					'<span style="color:red;">No .out files found in this folder.</span>' +
					(isToolkitResult
						? '<br><span style="color:#084298;">The job may still be running. Please click "Fetch Files" again later to check for the results.</span>'
						: "");
				return;
			}
			const genomes = extractAllGenomes(files);

			// Mode all vs all ou chaîne
			const expectedFileCount = genomes.length * (genomes.length - 1);

			if (outFiles.length === 1 && genomes.length === 2) {
				// Mode chaîne avec 2 génomes
				// console.log(outFiles, genomes);
				//mets les genomes dans l'ordre d'apparition du nom du fichier out
				const file = outFiles[0];
				const parts = file
					.replace(".out", "")
					.split("_")
					.map((part) => part.trim());
				ftpSelectedGenomes = parts;
				//cache le selecteur de fichiers et affiche la chaîne directement
				fileListDiv.style.display = "none";
				updateChainDivFTP(chainDiv, ftpSelectedGenomes, comparisonSources);
			} else if (outFiles.length === expectedFileCount) {
				// Mode all vs all
				fileListDiv.innerHTML =
					'<div style="margin-bottom:8px;color:#555;font-style:italic;">Select genomes in the desired order for the chain.</div>';
				populateGenomeListFTP(
					genomes,
					fileListDiv,
					ftpSelectedGenomes,
					chainDiv,
					comparisonSources,
				);
			} else {
				// Mode chaîne
				ftpSelectedGenomes = genomes;
				updateChainDivFTP(chainDiv, ftpSelectedGenomes, comparisonSources);
			}
		} catch (error) {
			if (toolkitIDFromURL) {
				console.log(toolkitIDFromURL);
				fileListDiv.innerHTML =
					'<span style="color:red;">No files found in this folder. If you just launched a Synflow analysis, please wait a few minutes for the files to be available.</span>';
			} else {
				fileListDiv.innerHTML = `<span style="color:red;">Error fetching files: ${error.message}</span>`;
			}
		}
	});

	//press enter is clicking the submit button
	ftpInput.addEventListener("keypress", (event) => {
		if (event.key === "Enter") {
			event.preventDefault(); // Empêche le comportement par défaut du formulaire
			fetchButton.click();
		}
	});

	// Parse le stdout.txt pour extraire les sources de comparaison
	function parseComparisonSources(logText) {
		const sources = {};
		const lines = logText.split("\n");
		let inSection = false;
		for (const line of lines) {
			if (line.includes("Comparison sources:")) {
				inSection = true;
				continue;
			}
			if (inSection) {
				if (!line.trim() || !line.includes(":")) {
					break;
				}
				const [pair, process] = line.split(":").map((s) => s.trim());
				if (pair && process) {
					sources[pair] = process;
				}
			}
		}
		return sources;
	}

	// Fonction pour afficher la chaîne sélectionnée avec tags de processus
	function updateChainDivFTP(chainDiv, genomes, sources = {}) {
		if (genomes.length > 0) {
			let html = "<b>Selected chain :</b> <br>";
			for (let i = 0; i < genomes.length; i++) {
				html += genomes[i];
				if (i < genomes.length - 1) {
					const pair = `${genomes[i]}_${genomes[i + 1]}`;
					const process = sources[pair] || "";
					if (process) {
						html += ` <span class="process-stack"><span class="process-tag">${process}</span><span class="process-arrow">&rarr;</span></span> `;
					} else {
						html += " &rarr; ";
					}
				}
			}
			chainDiv.innerHTML = html;
		} else {
			chainDiv.innerHTML = "";
		}
	}

	// Fonction pour afficher la liste des génomes et gérer la sélection
	function populateGenomeListFTP(
		genomes,
		listDiv,
		selectedGenomes,
		chainDiv,
		sources = {},
	) {
		listDiv.innerHTML = "";
		genomes.forEach((genome) => {
			const genomeDiv = document.createElement("div");
			genomeDiv.style.cursor = "pointer";
			genomeDiv.style.padding = "4px 8px";
			genomeDiv.style.margin = "2px 0";
			genomeDiv.style.borderRadius = "4px";
			genomeDiv.style.transition = "background 0.2s";
			genomeDiv.classList.add("genome-item");
			genomeDiv.dataset.fileName = genome;
			genomeDiv.textContent = genome.replaceAll("-", " ");

			genomeDiv.addEventListener("click", () => {
				const idx = selectedGenomes.indexOf(genome);
				if (idx === -1) {
					selectedGenomes.push(genome);
					genomeDiv.style.background = "grey";
					genomeDiv.style.color = "#fff";
				} else {
					selectedGenomes.splice(idx, 1);
					genomeDiv.style.background = "";
					genomeDiv.style.color = "";
				}
				updateChainDivFTP(chainDiv, selectedGenomes, sources);
			});

			listDiv.appendChild(genomeDiv);
		});
	}

	// Handler du bouton Draw
	drawButton.addEventListener("click", async () => {
		logActivity(
			"Loading FTP files for selected genomes: " +
				ftpSelectedGenomes.join(", "),
		);

		// Lance le spinner
		const target = document.getElementById("spinner");
		spinner.setStep("Starting...", 10);
		spinner.spin(target);

		fileUploadMode = "FTP";

		if (ftpSelectedGenomes.length < 2) {
			chainDiv.innerHTML =
				'<span style="color:red;">Please select at least 2 genomes to construct a chain.</span>';
			return;
		}

		const folder = ftpInput.value.trim();
		const allFiles = await fetchRemoteOutFileList(folder);

		//nettoie les espaces autour des noms de fichiers
		const allFilesTrimmed = new Set(allFiles.map((f) => f.trim()));

		// Construit la liste des fichiers nécessaires pour la chaîne
		const neededFiles = [];
		let missingFiles = [];
		for (let i = 0; i < ftpSelectedGenomes.length - 1; i++) {
			const fileName = `${ftpSelectedGenomes[i]}_${ftpSelectedGenomes[i + 1]}.out`;
			//nettoie les espaces autour des noms de fichiers
			const fileNameTrimmed = fileName.trim();
			if (allFilesTrimmed.has(fileNameTrimmed)) {
				neededFiles.push(fileNameTrimmed);
			} else {
				missingFiles.push(fileNameTrimmed);
			}
		}

		// Affiche un message si des fichiers sont manquants
		if (missingFiles.length > 0) {
			chainDiv.innerHTML = `<span style="color:red;">Missing file(s) :<br>${missingFiles.join("<br>")}</span>`;
			return;
		}

		// Télécharge les fichiers nécessaires et crée des objets File
		spinner.setStep(
			`Downloading ${neededFiles.length} comparison files...`,
			12,
		);
		const files = await Promise.all(
			neededFiles.map(async (file) => {
				const folderWithSlash = folder.endsWith("/") ? folder : folder + "/";
				const filePath = `${folderWithSlash}${file}`;
				const response = await fetch(filePath);
				const text = await response.text();
				return new File([text], file, { type: "text/plain" });
			}),
		);

		spinner.setStep("Searching optional files...", 15);
		//cherche les fichiers anchors, bed et jbrowse associés
		await searchAdditionalFiles(ftpSelectedGenomes, files, folder);

		// Simule un input file multiple pour handleFileUpload
		const dataTransfer = new DataTransfer();
		files.forEach((file) => dataTransfer.items.add(file));

		// Appelle la fonction de visualisation
		const visualizationContainer = document.getElementById("viz");
		visualizationContainer.innerHTML = "";
		d3.select("#info").html("");
		d3.select("#viz").call(zoom);
		d3.select("#viz").append("g").attr("id", "zoomGroup");
		handleFileUpload(dataTransfer.files, null, ftpSelectedGenomes, neededFiles);
	});

	// Partie droite : aide
	const helpContainer = document.createElement("div");
	helpContainer.style.flex = "0 0 45%";
	helpContainer.style.padding = "15px";
	helpContainer.style.backgroundColor = "#f8f9fa";
	helpContainer.style.borderRadius = "5px";
	helpContainer.style.border = "1px solid #dee2e6";
	helpContainer.style.overflowY = "auto";

	helpContainer.innerHTML = `
        <h5>FTP Import Help</h5>
        <div style="margin-top: 15px;">
            <ul style="padding-left: 20px;">
                <li>Paste the FTP folder URL containing your SyRI output files (.out).</li>
                <li>Click "Fetch Files" to list available files.</li>
                <li>If all possible pairs are detected, select genomes in the desired order for the chain.</li>
                <li>Click "Draw" to visualize the selected chain.</li>
            </ul>
            <div style="margin: 15px 0; padding: 10px; background-color: #fff; border-radius: 4px;">
                <strong>Example FTP URL:</strong>
                <div style="margin-top:5px; font-size:0.95em; color:#333;">
                    ftp://yourserver.org/path/to/syri/results/
                </div>
            </div>
            <div style="margin: 15px 0; padding: 10px; background-color: #fff; border-radius: 4px;">
                <strong>File naming:</strong>
                <ul style="padding-left: 20px;">
                    <li>ref-genome_query-genome.out</li>
                    <li>All vs all mode: all possible pairs must be present.</li>
                    <li>Chain mode: only consecutive pairs are needed.</li>
                </ul>
            </div>
        </div>
    `;

	// Assemblage final
	ftpSection.appendChild(formContainer);
	ftpSection.appendChild(helpContainer);

	return ftpSection;
}

export function createToolkitContainer() {
	//////////////////:
	// TOOLKIT
	///////////////////

	let synflowURL;

	const pageWrapper = document.createElement("div");
	pageWrapper.style.cssText = `
        display: flex;
        flex-direction: column;
        gap: 20px;
    `;

	// Conteneur principal avec 2 colonnes
	const mainContainer = document.createElement("div");
	mainContainer.className = "toolkit-main-wrapper";
	mainContainer.style.cssText = `
        display: flex !important;
        gap: 20px;
        flex-wrap: nowrap;
    `;

	// Colonne gauche : Toolkit
	const toolkitSection = document.createElement("div");
	toolkitSection.id = "toolkitContainer"; // L'ID que le toolkit cherche
	toolkitSection.style.cssText = `
        flex: 1;
        min-width: 400px;
    `;

	// Colonne droite : Help
	const helpSection = document.createElement("div");
	helpSection.id = "toolkit-help-section";
	helpSection.style.cssText = `
        flex: 0 0 500px;
        padding: 15px;
        background-color: #f8f9fa;
        border-radius: 5px;
        border: 1px solid #dee2e6;
        overflow-y: auto;
    `;
	const isLocalDockerHost = toolkit.isLocalDockerHost();
	const resultAvailabilityMarkup = isLocalDockerHost
		? "<p>Results are produced inside the SynFlow container and remain available in its mounted comparisons volume.</p>"
		: "<p>You can input your email to receive a notification when the analysis is complete. Results will be available for 10 days.</p>";
	const computingResourcesMarkup = isLocalDockerHost
		? "<b>Computing resources:</b> The Snakemake workflow runs locally inside the SynFlow Docker container and uses the number of CPU cores configured with <code>SNAKEMAKE_CORES</code>."
		: '<b>Computing resources:</b> Analysis runs on the <a href="https://isdm.umontpellier.fr/infrastructures/" target="_blank" style="color: #6c757d; text-decoration: underline;"><b>ISDM MESO HPC cluster</b></a>. Execution time depends on current cluster load and job queue. During peak usage, your job may wait in queue before starting.';

	// Contenu de l'aide
	helpSection.innerHTML = `
        <h5>About the workflow</h5>
        <div style="margin-top: 15px;">
            <p>The <b>Synflow workflow</b> detects synteny and chromosomal rearrangements between two or more genome assemblies.</p>
            <p>See the
                <a href="https://gitlab.cirad.fr/agap/cluster/snakemake/synflow" target="_blank">Synflow workflow documentation</a> for more information.
            </p>
            <p>Note: At least 2 fasta genomes are required. All pairwise combinations are processed.</p>
            <p>The <code>GFF3 files</code> is optional but required when any two genomes have different chromosome counts (triggers MCScanX).</p>

            <div style="margin-top: 10px; padding: 12px; background-color: #f8f9fa; border-radius: 5px; border-left: 4px solid #6c757d;">
            	<p style="margin: 0; font-size: 0.9em; color: #495057;">
                  <i class="fas fa-info-circle" style="color: #6c757d;"></i>
                  <b>File naming:</b> When providing GFF3 files, each GFF file must correspond to exactly one FASTA file with the same base name (case-sensitive).
                  Example: <code>refgenome.fasta</code> must be paired with <code>refgenome.gff</code>.
              </p>
            </div>

            <br/><p>The <code>Method</code> parameter applies only to the SyRI pipeline (same chromosome count pairs).</p>
            ${resultAvailabilityMarkup}

            <div style="margin-top: 10px; padding: 12px; background-color: #f8f9fa; border-radius: 5px; border-left: 4px solid #6c757d;">
                <p style="margin: 0; font-size: 0.9em; color: #495057;">
                    <i class="fas fa-server" style="color: #6c757d; margin-right: 6px;"></i>
                    ${computingResourcesMarkup}
                </p>
            </div>

        </div>



    `;

	const consoleWrapper = document.createElement("div");
	consoleWrapper.id = "console-wrapper";
	consoleWrapper.style.cssText = `
        width: 100%;
    `;

	// Assembler les colonnes
	mainContainer.appendChild(toolkitSection);
	mainContainer.appendChild(helpSection);

	pageWrapper.appendChild(mainContainer);
	pageWrapper.appendChild(consoleWrapper);

	document.body.appendChild(pageWrapper);

	//bouge la console quand elle arrive
	const moveConsoleIfExists = () => {
		const consoleDiv = document.getElementById("console");
		if (consoleDiv && consoleDiv.parentElement !== consoleWrapper) {
			consoleWrapper.appendChild(consoleDiv);
		}
	};
	moveConsoleIfExists();

	const observer = new MutationObserver(() => {
		moveConsoleIfExists();
	});

	observer.observe(document.body, {
		childList: true,
		subtree: true,
	});

	//charge le css de toolkit
	const toolkitCSS = document.createElement("link");
	toolkitCSS.rel = "stylesheet";

	const baseURL = globalThis.location.origin;
	const isDev = globalThis.location.pathname.startsWith("/synflow");

	toolkitCSS.href = isDev
		? `${baseURL}/synflow/toolkit/toolkit.css`
		: `${baseURL}/toolkit/toolkit.css`;

	document.head.appendChild(toolkitCSS);

	mainContainer.style.display = "flex"; // Afficher le container

	// Option pour générer le selecteur de service ou appeler un service spécifique
	const generateSelect = false;
	const serviceName = "synflow";

	//init toolkit
	toolkit.initToolkit(generateSelect, serviceName);

	//reception du toolkit path pour générer une url
	const updateJobStatus = (status, message, url = synflowURL) => {
		const consoleDiv = document.getElementById("console");
		if (!consoleDiv) return;

		let jobMsg = document.getElementById("job-status-msg");
		if (!jobMsg) {
			jobMsg = document.createElement("div");
			jobMsg.id = "job-status-msg";
			jobMsg.style.position = "sticky";
			jobMsg.style.top = "0";
			jobMsg.style.zIndex = "10";
			jobMsg.style.padding = "8px";
			jobMsg.style.marginBottom = "8px";
			jobMsg.style.borderRadius = "5px";
			jobMsg.style.fontSize = "small";
			jobMsg.style.fontWeight = "bold";
			jobMsg.style.boxShadow = "0 2px 6px rgba(0,0,0,0.04)";
			const consoleWrapper = document.getElementById("console-wrapper");
			if (consoleWrapper && consoleDiv.parentElement === consoleWrapper) {
				consoleWrapper.insertBefore(jobMsg, consoleDiv);
			} else {
				consoleDiv.parentElement?.insertBefore(jobMsg, consoleDiv);
			}
		} else {
			const consoleWrapper = document.getElementById("console-wrapper");
			if (consoleWrapper && consoleDiv.parentElement === consoleWrapper && jobMsg.nextElementSibling !== consoleDiv) {
				consoleWrapper.insertBefore(jobMsg, consoleDiv);
			}
		}

		const styles = {
			starting: ["#eaf3ff", "#9ec5fe", "#084298"],
			completed: ["#eaf7ea", "#b2d8b2", "#146c2e"],
			error: ["#f8d7da", "#f5c6cb", "#721c24"],
		};
		const [background, border, color] = styles[status] || styles.error;
		jobMsg.style.background = background;
		jobMsg.style.border = `1px solid ${border}`;
		jobMsg.style.color = color;

		const linkMarkup = url
			? `<br><a href="${url}" target="_blank" rel="noopener noreferrer">${url}</a>`
			: "";
		const copyMarkup = url && status !== "error"
			? `<button id="copy-link-btn" style="margin-left:10px;padding:4px 10px;border-radius:4px;border:1px solid ${border};background:#fff;cursor:pointer;">Copy Link</button>`
			: "";
		jobMsg.innerHTML = `${message}${linkMarkup}${copyMarkup}`;
		if (status === "starting") {
			const spinner = document.createElement("span");
			spinner.id = "job-status-spinner";
			spinner.style.cssText = "display:inline-block;width:13px;height:13px;margin-right:8px;border:3px solid #9ec5fe;border-top-color:#084298;border-radius:50%;vertical-align:-2px;animation:job-status-spin .8s linear infinite;";
			const style = document.createElement("style");
			style.textContent = "@keyframes job-status-spin { to { transform: rotate(360deg); } }";
			jobMsg.prepend(spinner, style);
		}

		const copyBtn = jobMsg.querySelector("#copy-link-btn");
		if (copyBtn) {
			copyBtn.addEventListener("click", (event) => {
				logActivity("Copying Synflow URL to clipboard");
				event.preventDefault();
				navigator.clipboard.writeText(url).then(() => {
					copyBtn.textContent = "Copied!";
					setTimeout(() => { copyBtn.textContent = "Copy Link"; }, 1500);
				}).catch(() => {
					copyBtn.textContent = "Error";
					setTimeout(() => { copyBtn.textContent = "Copy Link"; }, 1500);
				});
			});
		}
	};

	document.addEventListener("ToolkitPathEvent", (event) => {
		const toolkitID = String(event.detail);
		if (!/^toolkit_[A-Za-z0-9_-]+$/.test(toolkitID)) {
			updateJobStatus("error", "Job failed: Invalid toolkit ID", null);
			return;
		}
		console.log("Toolkit ID:", toolkitID);

		const encodedToolkitID = encodeURIComponent(toolkitID);
		const baseURL = globalThis.location.origin;
		synflowURL = globalThis.location.pathname.startsWith("/synflow")
			? `${baseURL}/synflow/?id=${encodedToolkitID}`
			: `${baseURL}/?id=${encodedToolkitID}`;

		updateJobStatus("starting", "Job started. Waiting for result files. Results will be available here for 10 days:");
	});

	document.addEventListener("JobSubmittedEvent", () => {
		updateJobStatus("starting", "Submitting analysis. Please wait...");
	});

	document.addEventListener("JobErrorEvent", (event) => {
		updateJobStatus("error", `Job failed: ${event.detail}`, null);
	});

	//reception des resultats de toolkit
	document.addEventListener("ToolkitResultEvent", (event) => {
		const toolkitID = String(event.detail);
		if (!/^toolkit_[A-Za-z0-9_-]+$/.test(toolkitID)) {
			updateJobStatus("error", "Job failed: Invalid toolkit ID", null);
			return;
		}
		console.log("Toolkit ID received:", toolkitID);

		const encodedToolkitID = encodeURIComponent(toolkitID);
		const baseURL = globalThis.location.origin;
		synflowURL = globalThis.location.pathname.startsWith("/synflow")
			? `${baseURL}/synflow/?id=${encodedToolkitID}`
			: `${baseURL}/?id=${encodedToolkitID}`;
		updateJobStatus("completed", "Job completed. Results are available here for 10 days:");

		const consoleDiv = document.getElementById("console");
		let buttonContainer = document.getElementById("job-result-actions");
		let downloadButton;
		let loadOutputButton;

		if (!buttonContainer) {
			buttonContainer = document.createElement("div");
			buttonContainer.id = "job-result-actions";
			buttonContainer.style.marginTop = "10px";
			buttonContainer.style.marginLeft = "10px";
			buttonContainer.style.display = "flex";
			buttonContainer.style.gap = "10px";
			buttonContainer.style.flexWrap = "wrap";

			downloadButton = document.createElement("a");
			downloadButton.textContent = "Download output files (.zip)";
			downloadButton.style.display = "inline-block";
			downloadButton.style.padding = "6px 12px";
			downloadButton.style.backgroundColor = "#555";
			downloadButton.style.color = "#fff";
			downloadButton.style.textDecoration = "none";
			downloadButton.style.borderRadius = "4px";
			downloadButton.style.cursor = "pointer";
			downloadButton.style.border = "none";
			downloadButton.style.fontFamily = "inherit";
			downloadButton.style.fontSize = "inherit";
			buttonContainer.appendChild(downloadButton);

			loadOutputButton = document.createElement("a");
			loadOutputButton.textContent = "Draw output";
			loadOutputButton.style.display = "inline-block";
			loadOutputButton.style.padding = "6px 12px";
			loadOutputButton.style.backgroundColor = "#555";
			loadOutputButton.style.color = "#fff";
			loadOutputButton.style.textDecoration = "none";
			loadOutputButton.style.borderRadius = "4px";
			loadOutputButton.style.cursor = "pointer";
			loadOutputButton.style.border = "none";
			loadOutputButton.style.fontFamily = "inherit";
			loadOutputButton.style.fontSize = "inherit";
			buttonContainer.appendChild(loadOutputButton);
			// Les actions sont regroupées dans l'encart de statut, hors du flux de logs.
			const jobMsg = document.getElementById("job-status-msg");
			(jobMsg || consoleWrapper).appendChild(buttonContainer);
		} else {
			downloadButton = buttonContainer.querySelector("[data-job-download]");
			loadOutputButton = buttonContainer.querySelector("[data-job-draw]");
			if (buttonContainer.parentElement !== consoleWrapper) {
				const jobMsg = document.getElementById("job-status-msg");
				(jobMsg || consoleWrapper).appendChild(buttonContainer);
			}
		}

		downloadButton.dataset.jobDownload = "true";
		loadOutputButton.dataset.jobDraw = "true";
		downloadButton.href = new URL(
			"/download-toolkit/" + encodeURIComponent(toolkitID),
			toolkit.getBackendURL(),
		).toString();
		downloadButton.setAttribute("download", `${toolkitID}_output.zip`);
		loadOutputButton.href = synflowURL;

		//scroll jusqu'en bas de la console
		consoleDiv.scrollTop = consoleDiv.scrollHeight;

		// event pour lancer le dessin des fichiers de sortie
		//loadOutputButton.addEventListener("click", async (event) => {
		// 	logActivity("Loading toolkit output file: " + path);
		// 	//prevent default
		// 	event.preventDefault();
		// 	try {
		// 		// Sélectionne et affiche l'onglet 'upload'
		// 		const menuColumn = document.querySelector('[data-option="upload"]');
		// 		if (menuColumn) menuColumn.click();

		// 		const response = await fetch(path);
		// 		const text = await response.text();
		// 		const fileName = path.split("/").pop();
		// 		const bandFile = new File([text], fileName, { type: "text/plain" });

		// 		// Creating DataTransfer objects to simulate file upload
		// 		const bandDataTransfer = new DataTransfer();

		// 		// Add files to the DataTransfer objects
		// 		bandDataTransfer.items.add(bandFile);

		// 		// Set the files to the input fields
		// 		const bandInput = document.getElementById("band-files");
		// 		bandInput.files = bandDataTransfer.files;

		// 	} catch (error) {
		// 		console.error("Error fetching the file:", error);
		// 	}
		// });
	});

	return pageWrapper;
}

export function updateFileList(files, { manualOrder = false } = {}) {
	//reinitialise la liste des genomes
	selectedGenomes = [];
	updateChainDiv();
	const selectionContainer = document.getElementById("local-genome-selection");
	selectionContainer.replaceChildren();

	const outFiles = Array.from(files).filter((file) =>
		file.name.endsWith(".out"),
	);
	if (!outFiles.length) return;
	if (outFiles.length === 1) {
		const { reference, query } = getOutGenomeNames(outFiles[0].name);
		fileOrderMode = "chain";
		selectedGenomes = [reference, query];
		updateChainDiv();
		return;
	}

	//detecte le all vs all
	const genomes = extractAllGenomes(outFiles.map((file) => file.name));
	const expectedFileCount = genomes.length * (genomes.length - 1);

	if (manualOrder || outFiles.length === expectedFileCount) {
		fileOrderMode = manualOrder ? "manual" : "allvsall";
		//affiche un message pour selectionner les genomes dans l'ordre souhaité :
		const allvsAllMessage = document.createElement("div");
		allvsAllMessage.textContent =
			"Select genomes in the desired order for the chain.";
		allvsAllMessage.style.marginTop = "10px";
		allvsAllMessage.style.fontSize = "0.9em";
		allvsAllMessage.style.color = "#555";
		allvsAllMessage.style.fontStyle = "italic";
		allvsAllMessage.style.padding = "5px";
		allvsAllMessage.style.backgroundColor = "#f9f9f9";
		allvsAllMessage.style.border = "1px solid #ddd";
		allvsAllMessage.style.borderRadius = "4px";
		allvsAllMessage.style.textAlign = "center";
		//affiche le selection des genomes
		const fileListDiv = document.createElement("div");
		fileListDiv.setAttribute("id", "existing-files-list");
		fileListDiv.style.maxHeight = "180px";
		fileListDiv.style.overflowY = "auto";
		fileListDiv.style.border = "1px solid #ccc";
		fileListDiv.style.padding = "5px";

		selectionContainer.append(allvsAllMessage, fileListDiv);

		populateGenomeList(genomes, fileListDiv);
	} else {
		// Mode chaîne
		fileOrderMode = "chain";
		console.log("Chain mode detected with genomes: ", genomes);

		// Sélection ordonnée
		selectedGenomes = genomes;
		updateChainDiv();
	}
}

function populateGenomeList(genomes, listDiv) {
	genomes.forEach((genome) => {
		const genomeDiv = document.createElement("div");
		genomeDiv.style.cursor = "pointer";
		genomeDiv.style.padding = "4px 8px";
		genomeDiv.style.margin = "2px 0";
		genomeDiv.style.borderRadius = "4px";
		genomeDiv.style.transition = "background 0.2s";
		genomeDiv.classList.add("genome-item");
		genomeDiv.dataset.fileName = genome; // vrai nom de fichier

		//affiche le nom sans tiret et avec une majuscule en première lettre
		genomeDiv.textContent = genome
			.replaceAll("-", " ")
			.replace(/^\w/, (c) => c.toUpperCase());

		genomeDiv.addEventListener("click", () => {
			logActivity("Toggling genome selection: " + genome);
			const nextSelection = Array.from(selectedGenomes);
			const idx = nextSelection.indexOf(genome);
			if (idx === -1) {
				nextSelection.push(genome);
			} else {
				nextSelection.splice(idx, 1);
			}
			replaceExistingSelectedGenomes(nextSelection, listDiv);
		});

		listDiv.appendChild(genomeDiv);
	});
}

async function readChromosomeLengths(file) {
	try {
		const text = await file.text();
		const lengths = {};
		const lines = text.split("\n");
		lines.forEach((line) => {
			const parts = line.split("\t");
			if (parts.length === 2) {
				lengths[parts[0]] = +parts[1];
			}
		});
		return lengths;
	} catch (error) {
		throw new Error(error);
	}
}

export let genomeLengths = {};

export function loadAllChromosomeLengths(files) {
	const lengthPromises = Array.from(files).map((file) => {
		const genome = file.name.replace(".chrlen", ""); // Extraire le nom du génome sans l'extension
		return readChromosomeLengths(file).then((lengths) => {
			genomeLengths[genome] = lengths;
		});
	});
	return Promise.all(lengthPromises);
}

async function searchAdditionalFiles(selectedGenomes, files, folder) {
	const folderWithSlash = folder.endsWith("/") ? folder : folder + "/";

	bedFiles = await Promise.all(
		selectedGenomes.map(async (genome) => {
			const bedFilePath = `${folderWithSlash}${genome}.bed`;
			try {
				const response = await fetch(bedFilePath);
				if (response.ok) {
					const text = await response.text();
					return new File([text], `${genome}.bed`, { type: "text/plain" });
				}
			} catch (error) {
				console.log(`Error fetching bed file for ${genome}:`, error);
			}
			return null;
		}),
	);

	anchorsFiles = [];
	await Promise.all(
		files.map(async (file) => {
			const anchorsFileName = file.name.replace(".out", ".anchors");
			const anchorsFilePath = `${folderWithSlash}${anchorsFileName}`;
			try {
				const response = await fetch(anchorsFilePath);
				if (response.ok) {
					const text = await response.text();
					anchorsFiles.push(
						new File([text], anchorsFileName, { type: "text/plain" }),
					);
				}
			} catch (error) {
				console.log(`Error fetching anchors file for ${file.name}:`, error);
			}
		}),
	);

	const jbrowseFileName = "jbrowse_link.json";
	const jbrowseFilePath = `${folderWithSlash}${jbrowseFileName}`;

	try {
		const jbrowseResponse = await fetch(jbrowseFilePath);
		if (jbrowseResponse.ok) {
			jbrowseLinks = await jbrowseResponse.json();
		}
	} catch (error) {
		console.log("Error fetching jbrowse links:", error);
	}
}
